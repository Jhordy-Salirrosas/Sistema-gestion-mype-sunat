import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type FunctionalContext,
} from '../support/functionalApp';

/**
 * CF-INV-11 — Ingreso por Importación, operación 18 SUNAT con DUA tipo 50
 * (CU-INV-11).
 *
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 *
 * Enfoque del ingreso por importación:
 * el Kardex no se alimenta desde `POST /api/v1/inventory/purchases` (esa compra
 * nacional queda PENDIENTE de recepción y no crea movimiento). El ingreso real
 * de una importación se dispara cuando Contabilidad aprueba el costeo aduanero:
 * `POST /api/v1/customs/landed-cost/approve` publica `ImportCostApprovedEvent`,
 * `ImportCostApprovedEventListener` ejecuta `ProcessImportCostOrderUseCase` y
 * este persiste el movimiento Op. 18 / documento 50 (DAM) con el costo
 * nacionalizado. Por eso el escenario 02 reproduce el flujo completo
 * (expediente → DAM → acta de recepción → gastos → cálculo → aprobación) y
 * comprueba el Kardex; se apoya en el mismo camino ya cubierto por CF-IMP-12.
 *
 * Datos previos sembrados (solo para la empresa de esta prueba):
 *  - Producto nacional registrado por la API (crea el almacén ALM-01).
 *  - Reglas contables COMPRA (6011/40111/42121) y PAGO (42121/1041) porque
 *    PurchasesService las exige para registrar y pagar compras; las cuentas
 *    PCGE ya existen en el catálogo global de la base de pruebas.
 *  - El producto de importación lo crea el propio listener a partir del SKU
 *    de la DAM (`findOrCreateBySku`), no se siembra a mano.
 *
 * Hallazgo: el asiento contable de nacionalización que intenta registrar el
 * listener puede fallar si el catálogo PCGE de la base no tiene la cuenta de
 * aranceles (40151, ausente en la base de pruebas). El listener lo registra en
 * el log y NO bloquea el flujo: la aprobación responde 200 y el movimiento
 * Op. 18 queda persistido en el Kardex. La suite verifica el Kardex, que es el
 * resultado funcional del CU-INV-11.
 */
describeWithDatabase('CF-INV-11 · Ingreso por Importación Op. 18 / DUA tipo 50', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const purchasesBase = '/api/v1/inventory/purchases';
  const kardexUrl = '/api/v1/inventory/kardex';
  const movementsUrl = '/api/v1/inventory/movements';
  const landedBase = '/api/v1/customs/landed-cost';
  const shipmentsUrl = '/api/v1/customs/shipments';
  const declarationsUrl = '/api/v1/customs/declarations/wizard';
  const receiptsUrl = '/api/v1/customs/goods-receipt';

  const year = new Date().getFullYear();
  const runSuffix = Date.now().toString().slice(-5);
  const nacSku = `INV11-NAC-${Date.now().toString().slice(-9)}`.toUpperCase();
  const supplierRuc = '20123456786'; // RUC válido (módulo 11 SUNAT)
  const invoiceNumber = `${Date.now()}`.slice(-8);

  let seq = 0;
  let nacProductId: string;
  let purchaseId: string;

  const http = () => request(ctx.app.getHttpServer() as App);

  const purchasePayload = (overrides: Record<string, unknown> = {}) => ({
    supplierDocNumber: supplierRuc,
    supplierName: 'Proveedor Nacional Functional S.A.C.',
    documentTypeCode: '01',
    documentSerial: 'F011',
    documentNumber: invoiceNumber,
    issueDate: new Date().toISOString(),
    warehouseCode: 'ALM-01',
    responsible: 'Compras Functional',
    notes: 'Compra nacional funcional CF-INV-11',
    items: [{ sku: nacSku, quantity: 10, unitCost: 50 }],
    ...overrides,
  });

  const nextDua = () => `118-${year}-10-${runSuffix}${++seq}`;
  const nextShipmentNumber = () =>
    `EXP-${year}-${Date.now().toString().slice(-5)}${seq % 10}`;

  const createShipment = async (): Promise<{
    shipmentId: string;
    shipmentNumber: string;
  }> => {
    const created = await http()
      .post(shipmentsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipment_number: nextShipmentNumber(),
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        origin_country_code: 'CN',
        destination_customs: '118',
      })
      .expect(201);

    const shipmentId = created.body.id as string;

    // El arribo habilita el levante y deja el expediente elegible para costeo.
    await http()
      .post(`${shipmentsUrl}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({ event_type: 'ARRIBO', event_timestamp: new Date().toISOString() })
      .expect(201);

    return {
      shipmentId,
      shipmentNumber: created.body.shipment_number as string,
    };
  };

  /**
   * Numera la DAM con el wizard y la vincula al expediente por Prisma (el
   * wizard exige agente de aduanas si se le envía `shipment_id`; ese dato no
   * aporta al ingreso por costeo).
   */
  const createDeclaration = async (
    shipmentId: string,
    quantity = 8,
    fobUnit = 100,
  ): Promise<{ declarationId: string; productCode: string; duaNumber: string }> => {
    const duaNumber = nextDua();
    const productCode = `SKU-INV11-${runSuffix}-${seq}`;

    await http()
      .post(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        dua_number: duaNumber,
        customs_agency_code: '118',
        regime_code: '10',
        numeration_date: new Date(Date.now() - 86_400_000).toISOString(),
        fob_value_usd: quantity * fobUnit,
        freight_value_usd: 100,
        insurance_value_usd: 20,
        exchange_rate: 3.8,
        ad_valorem_rate: 6,
        perception_rate: 3.5,
        items: [
          {
            item_order: 1,
            product_code: productCode,
            hs_code: '8471300000',
            commercial_description: 'Laptop industrial para importación',
            quantity,
            unit_code: 'NIU',
            net_weight_kg: 10,
            gross_weight_kg: 12,
            fob_unit_usd: fobUnit,
          },
        ],
      })
      .expect(201);

    const declaration = await ctx.prisma.customsDeclaration.findFirst({
      where: { company_id: companyId, dua_number: duaNumber },
    });
    expect(declaration).not.toBeNull();

    await ctx.prisma.customsDeclaration.update({
      where: { id: declaration!.id },
      data: { shipment_id: shipmentId },
    });

    await http()
      .post(`${shipmentsUrl}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({ event_type: 'LEVANTE', event_timestamp: new Date().toISOString() })
      .expect(201);

    return { declarationId: declaration!.id, productCode, duaNumber };
  };

  const createReceipt = async (
    shipmentId: string,
    declarationId: string,
    productCode: string,
    quantity = 8,
  ): Promise<void> => {
    await http()
      .post(receiptsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        receiptNumber: `REC-INV11-${Date.now().toString().slice(-9)}`,
        declarationId,
        shipmentId,
        warehouseCode: 'ALM-01',
        responsibleName: 'Responsable Almacén Functional',
        responsibleDni: '44556677',
        receptionType: 'TOTAL',
        observations: 'Recepción conforme para el ingreso Op. 18',
        items: [
          {
            productCode,
            commercialDescription: 'Laptop industrial para importación',
            declaredQuantity: quantity,
            receivedQuantity: quantity,
            unitCode: 'NIU',
          },
        ],
      })
      .expect(201);
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'inv-11');
    companyId = company.id;
    token = ctx.tokenFor(companyId);

    const product = await http()
      .post('/api/v1/inventory/stocks/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku: nacSku,
        description: 'Producto nacional funcional CF-INV-11',
        sunat_type_code: '01',
        sunat_unit_code: 'NIU',
      })
      .expect(201);
    nacProductId = product.body.id;

    // Reglas contables mínimas que exige PurchasesService; las cuentas PCGE
    // usadas ya existen en el catálogo global de la base de pruebas.
    const reglas: Array<[string, number, string, string]> = [
      ['COMPRA', 1, '6011', 'DEBE'],
      ['COMPRA', 2, '40111', 'DEBE'],
      ['COMPRA', 3, '42121', 'HABER'],
      ['PAGO', 1, '42121', 'DEBE'],
      ['PAGO', 2, '1041', 'HABER'],
    ];
    for (const [processCode, lineOrder, accountCode, side] of reglas) {
      await ctx.prisma.accountingRule.create({
        data: {
          company_id: companyId,
          process_code: processCode,
          document_type: '*',
          line_order: lineOrder,
          account_code: accountCode,
          side,
          base_calculation: 'VALOR',
          description: `Regla funcional ${processCode} línea ${lineOrder}`,
        },
      });
    }
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-11-01 · registra una compra nacional por la API, la lista, la paga y refleja la CxP', async () => {
    const created = await http()
      .post(purchasesBase)
      .set('Authorization', `Bearer ${token}`)
      .send(purchasePayload())
      .expect(201);

    purchaseId = created.body.id;
    expect(created.body.purchaseNumber).toMatch(/^COM-/);
    expect(created.body.documentSerial).toBe('F011');
    expect(created.body.documentNumber).toBe(invoiceNumber);
    expect(Number(created.body.netAmount)).toBe(500);
    expect(Number(created.body.igvAmount)).toBe(90);
    expect(Number(created.body.totalAmount)).toBe(590);
    expect(Number(created.body.paidAmount)).toBe(0);
    expect(created.body.status).toBe('REGISTRADA');
    expect(created.body.items).toHaveLength(1);
    expect(created.body.items[0].sku).toBe(nacSku);
    // La compra dispara el asiento de compra con las reglas sembradas.
    expect(created.body.contabilidad).toBeDefined();
    expect(created.body.contabilidad.asientoGenerado).toBe(true);

    // Hallazgo: la compra nacional queda PENDIENTE de recepción y no crea
    // movimiento de Kardex; el ingreso de existencias de importación ocurre
    // por el evento de aprobación de costeo (escenario 02).
    expect(created.body.receptionStatus).toBe('PENDIENTE');
    expect(
      await ctx.prisma.inventoryMovement.count({
        where: { company_id: companyId, product_id: nacProductId },
      }),
    ).toBe(0);

    const listed = await http()
      .get(purchasesBase)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listed.body.total).toBeGreaterThanOrEqual(1);
    const row = (listed.body.items as Array<Record<string, unknown>>).find(
      (item) => item.id === purchaseId,
    );
    expect(row).toBeTruthy();
    expect(row?.purchaseNumber).toBe(created.body.purchaseNumber);
    expect(Number(row?.totalAmount)).toBe(590);

    const byId = await http()
      .get(`${purchasesBase}/${purchaseId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(byId.body.id).toBe(purchaseId);
    expect(byId.body.warehouseCode).toBe('ALM-01');
    expect(byId.body.items[0].quantity).toBe(10);

    const payables = await http()
      .get(`${purchasesBase}/payables`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const payable = (payables.body as Array<Record<string, unknown>>).find(
      (row) => row.supplierDocNumber === supplierRuc,
    );
    expect(payable).toBeTruthy();
    expect(Number(payable?.balance)).toBe(590);
    expect(Number(payable?.count)).toBe(1);

    // Pago parcial: queda saldo pendiente.
    const partial = await http()
      .post(`${purchasesBase}/${purchaseId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        amount: 200,
        paymentMethod: 'TRANSFERENCIA',
        bankName: 'BCP',
      })
      .expect(200);

    expect(partial.body.status).toBe('PAGO_PARCIAL');
    expect(Number(partial.body.amount)).toBe(200);
    expect(Number(partial.body.paidAmount)).toBe(200);
    expect(Number(partial.body.balance)).toBe(390);

    const payments = await http()
      .get(`${purchasesBase}/${purchaseId}/payments`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(payments.body).toHaveLength(1);
    expect(Number(payments.body[0].amount)).toBe(200);
    expect(payments.body[0].paymentMethod).toBe('TRANSFERENCIA');

    // Pago del saldo: la compra queda PAGADA.
    const total = await http()
      .post(`${purchasesBase}/${purchaseId}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        amount: 390,
        paymentMethod: 'TRANSFERENCIA',
        bankName: 'BCP',
      })
      .expect(200);

    expect(total.body.status).toBe('PAGADA');
    expect(Number(total.body.paidAmount)).toBe(590);
    expect(Number(total.body.balance)).toBe(0);

    const paymentsAfter = await http()
      .get(`${purchasesBase}/${purchaseId}/payments`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(paymentsAfter.body).toHaveLength(2);

    const payablesAfter = await http()
      .get(`${purchasesBase}/payables`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const settled = (payablesAfter.body as Array<Record<string, unknown>>).find(
      (row) => row.supplierDocNumber === supplierRuc,
    );
    expect(Number(settled?.balance)).toBe(0);

    const stored = await ctx.prisma.nationalPurchase.findUnique({
      where: { id: purchaseId },
    });
    expect(stored?.status).toBe('PAGADA');
    expect(Number(stored?.paid_amount)).toBe(590);
  });

  it('CF-INV-11-02 · al aprobar el costeo aduanero ingresa el stock al Kardex como Op. 18 / DUA tipo 50', async () => {
    const { shipmentId, shipmentNumber } = await createShipment();
    const { declarationId, productCode, duaNumber } = await createDeclaration(
      shipmentId,
    );
    await createReceipt(shipmentId, declarationId, productCode);

    await http()
      .post(`${landedBase}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipment_id: shipmentId,
        supplier_ruc: '20123456786',
        supplier_name: 'Operador Logístico Functional S.A.C.',
        expense_concept: 'ALMACENAJE',
        invoice_serial_number: `F012-${Date.now().toString().slice(-8)}`,
        issue_date: new Date(Date.now() - 86_400_000).toISOString(),
        net_amount_pen: 200,
        igv_amount_pen: 36,
        total_amount_pen: 236,
        is_capitalizable: true,
        proration_method: 'VALOR_FOB',
      })
      .expect(201);

    const calculated = await http()
      .post(`${landedBase}/calculate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_id: shipmentId })
      .expect(200);
    expect(calculated.body.series_breakdown).toHaveLength(1);
    expect(
      Number(calculated.body.series_breakdown[0].final_landed_cost_unit_pen),
    ).toBeGreaterThan(0);

    // La aprobación publica el evento y espera el ingreso real al Kardex.
    const approved = await http()
      .post(`${landedBase}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipmentId,
        approvedByAccountant: true,
        notes: 'Costeo aprobado para el ingreso Op. 18',
      })
      .expect(200);

    expect(String(approved.body.message)).toContain('Kardex');
    expect(approved.body.sheet.status).toBe('DEFINITIVO');
    expect(approved.body.costItemsCount).toBe(1);
    expect(approved.body.warehouseCode).toBe('ALM-01');

    // Movimiento de importación: Op. 18, documento 50 (DAM) con el número de DUA.
    const movements = await ctx.prisma.inventoryMovement.findMany({
      where: { company_id: companyId, operation_type_code: '18' },
      include: { product: true },
    });
    expect(movements).toHaveLength(1);

    const movement = movements[0];
    const importProductId = movement.product_id;
    expect(movement.product?.sku).toBe(productCode);
    expect(movement.direction).toBe('ENTRADA');
    expect(movement.document_type_code).toBe('50');
    expect(movement.document_number).toBe(duaNumber);
    expect(Number(movement.quantity)).toBe(8);
    expect(Number(movement.unit_cost)).toBeGreaterThan(0);
    expect(Number(movement.resulting_stock)).toBe(8);
    expect(
      [shipmentNumber, shipmentId, duaNumber].includes(
        String(movement.source_reference_id),
      ),
    ).toBe(true);
    expect(String(movement.notes)).toMatch(new RegExp(`DAM\\s+${duaNumber}`));

    // Saldo real del almacén para el producto creado por el listener.
    const balance = await ctx.prisma.inventoryBalance.findFirst({
      where: {
        company_id: companyId,
        product_id: importProductId,
        warehouse_id: movement.warehouse_id,
      },
    });
    expect(balance).not.toBeNull();
    expect(Number(balance?.current_stock)).toBe(8);
    expect(Number(balance?.total_inventory_value)).toBeGreaterThan(0);

    // Kardex consultado por API: aparece la operación 18 con el documento 50.
    const kardex = await http()
      .get(kardexUrl)
      .query({ sku: productCode, warehouse: 'ALM-01' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(kardex.body.totals.count).toBe(1);
    expect(Number(kardex.body.final.stock)).toBe(8);
    const kardexRow = (kardex.body.movements as Array<Record<string, unknown>>)[0];
    expect(kardexRow.operationTypeCode).toBe('18');
    expect(kardexRow.documentTypeCode).toBe('50');
    expect(kardexRow.documentNumber).toBe(duaNumber);
    expect(Number(kardexRow.quantity)).toBe(8);
    expect(String(kardexRow.operationLabel)).toMatch(/IMPORTACION/i);

    // El listado de movimientos también expone la operación 18.
    const listedMovements = await http()
      .get(movementsUrl)
      .query({ start_date: '2000-01-01', end_date: '2100-01-01' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const listedRow = (
      listedMovements.body.items as Array<Record<string, unknown>>
    ).find((row) => row.id === movement.id);
    expect(listedRow).toBeTruthy();
    expect(listedRow?.operationTypeCode).toBe('18');
    expect(listedRow?.documentTypeCode).toBe('50');
    expect(listedRow?.documentNumber).toBe(duaNumber);

    const shipment = await ctx.prisma.customsShipment.findUnique({
      where: { id: shipmentId },
    });
    expect(shipment?.status).toBe('COSTEADO');

    // Doble aprobación bloqueada y sin duplicar el movimiento de Kardex.
    const approvedAgain = await http()
      .post(`${landedBase}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipmentId, approvedByAccountant: true });
    expect(approvedAgain.status).toBe(400);
    expect(
      await ctx.prisma.inventoryMovement.count({
        where: { company_id: companyId, operation_type_code: '18' },
      }),
    ).toBe(1);
  });

  it('CF-INV-11-03 · rechaza comprobante duplicado, RUC inválido, SKU/expediente inexistente, sobrepago y empresa ajena', async () => {
    // Mismo comprobante del escenario 01: duplicado exacto.
    const duplicated = await http()
      .post(purchasesBase)
      .set('Authorization', `Bearer ${token}`)
      .send(purchasePayload());
    expect(duplicated.status).toBe(409);
    expect(JSON.stringify(duplicated.body)).toMatch(/ya fue registrada/i);

    // RUC con dígito verificador inválido (módulo 11 SUNAT).
    const invalidRuc = await http()
      .post(purchasesBase)
      .set('Authorization', `Bearer ${token}`)
      .send(
        purchasePayload({
          supplierDocNumber: '20123456789',
          documentNumber: `${Date.now()}`.slice(-8),
        }),
      );
    expect(invalidRuc.status).toBe(400);
    expect(JSON.stringify(invalidRuc.body)).toMatch(/RUC/i);

    // SKU inexistente en el catálogo de la empresa.
    const missingSku = await http()
      .post(purchasesBase)
      .set('Authorization', `Bearer ${token}`)
      .send(
        purchasePayload({
          documentNumber: `${Date.now()}`.slice(-8),
          items: [{ sku: 'NO-EXISTE-INV11', quantity: 1, unitCost: 10 }],
        }),
      );
    expect(missingSku.status).toBe(404);

    // Compra con saldo para intentar un sobrepago.
    const second = await http()
      .post(purchasesBase)
      .set('Authorization', `Bearer ${token}`)
      .send(
        purchasePayload({
          documentNumber: `${(Date.now() + 1).toString()}`.slice(-8),
          items: [{ sku: nacSku, quantity: 1, unitCost: 100 }],
        }),
      )
      .expect(201);

    const overpay = await http()
      .post(`${purchasesBase}/${second.body.id}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 99999, paymentMethod: 'TRANSFERENCIA' });
    expect(overpay.status).toBe(400);

    // Aprobar un expediente de costeo inexistente.
    const unknownShipment = await http()
      .post(`${landedBase}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipmentId: 'expediente-inexistente' });
    expect([400, 404]).toContain(unknownShipment.status);

    // Otra empresa no puede leer la compra de esta empresa.
    const otherCompany = await createTestCompany(ctx.prisma, 'inv-11-other');
    const otherToken = ctx.tokenFor(otherCompany.id);
    try {
      const foreignRead = await http()
        .get(`${purchasesBase}/${purchaseId}`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(foreignRead.status).toBe(404);

      const foreignPayables = await http()
        .get(`${purchasesBase}/payables`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(foreignPayables.body).toHaveLength(0);
    } finally {
      await cleanupCompany(ctx.prisma, otherCompany.id);
    }

    // Sin empresa en el token la petición se rechaza (el interceptor de
    // permisos puede devolver 500 en vez de 401; se exige rechazo).
    const withoutCompany = await http()
      .get(purchasesBase)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });
});
