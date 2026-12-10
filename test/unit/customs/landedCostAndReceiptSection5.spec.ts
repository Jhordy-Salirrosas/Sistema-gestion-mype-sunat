import { BadRequestException } from '@nestjs/common';
import { ConfirmGoodsReceiptUseCase } from '../../../src/modules/customs/application/use-cases/confirmGoodsReceiptUseCase';
import { ApproveLandedCostSheetUseCase } from '../../../src/modules/customs/application/use-cases/approveLandedCostSheetUseCase';
import { GetCustomsDeclarationByIdUseCase } from '../../../src/modules/customs/application/use-cases/getCustomsDeclarationByIdUseCase';
import { AddLocalExpenseUseCase } from '../../../src/modules/customs/application/use-cases/addLocalExpenseUseCase';
import { LandedCostController } from '../../../src/modules/customs/infrastructure/controllers/landedCostController';
import { CalculateLandedCostDto } from '../../../src/modules/customs/application/dto/calculateLandedCostDto';
import { RegisterDuaWizardUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaWizardUseCase';
import { PrismaLandedCostRepository } from '../../../src/modules/customs/infrastructure/persistence/prismaLandedCostRepository';
import { LandedCostStatus } from '../../../src/modules/customs/domain/enums/landedCostStatus.enum';
import { NestCustomsEventPublisherAdapter } from '../../../src/modules/customs/infrastructure/adapters/nestCustomsEventPublisherAdapter';
import { CustomsDeclarationEntity } from '../../../src/modules/customs/domain/entities/customsDeclarationEntity';
import { ShipmentStatus } from '../../../src/modules/customs/domain/enums/shipmentStatus.enum';

describe('Sección 5 — Acta de Recepción, Landed Cost NIC 2 y Sincronización', () => {
  it('ConfirmGoodsReceiptUseCase valida duplicados, mermas y sincroniza Etapas 11 y 12', async () => {
    const goodsReceiptRepo: any = {
      listByCompany: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockImplementation(async (r: any) => r),
    };
    const publisher: any = { publishReceiptConfirmed: jest.fn().mockResolvedValue(undefined) };
    const customsRepo: any = {
      findDeclarationById: jest.fn().mockResolvedValue(
        new CustomsDeclarationEntity({
          id: 'decl-1',
          companyId: 'comp-1',
          shipmentId: 'ship-1',
          duaNumber: '118-2026-10-822383',
          customsAgencyCode: '118',
          regimeCode: '10',
          numerationDate: new Date('2026-12-10T12:00:00Z'),
          fobValueUsd: 538,
          freightValueUsd: 120,
          insuranceValueUsd: 15,
          cifValueUsd: 673,
          exchangeRate: 3.82,
          cifValuePen: 2570.86,
          adValoremRate: 0,
          adValoremAmountPen: 0,
          igvRate: 16,
          ipmRate: 2,
          igvIpmAmountPen: 462.75,
          perceptionRate: 3.5,
          perceptionAmountPen: 106.18,
          totalCustomsTaxesPen: 568.93,
          status: 'LIQUIDADO',
        }),
      ),
    };
    const shipmentRepo: any = {
      addEvent: jest.fn().mockResolvedValue({}),
      syncLinkedOrderFromShipment: jest.fn().mockResolvedValue(undefined),
    };

    const confirmUc = new ConfirmGoodsReceiptUseCase(
      goodsReceiptRepo,
      publisher,
      customsRepo,
      shipmentRepo,
    );

    // Merma > recibida falla
    await expect(
      confirmUc.execute(
        {
          receiptNumber: 'REC-EXP-2026-0004',
          declarationId: 'decl-1',
          responsibleName: 'Almacén Central',
          items: [
            {
              productCode: 'COMP-01',
              commercialDescription: 'Microcontroladores',
              declaredQuantity: 100,
              receivedQuantity: 90,
              damagedQuantity: 95,
            },
          ],
        },
        'comp-1',
      ),
    ).rejects.toThrow(BadRequestException);

    // Faltante sin observación falla
    await expect(
      confirmUc.execute(
        {
          receiptNumber: 'REC-EXP-2026-0004',
          declarationId: 'decl-1',
          responsibleName: 'Almacén Central',
          items: [
            {
              productCode: 'COMP-01',
              commercialDescription: 'Microcontroladores',
              declaredQuantity: 100,
              receivedQuantity: 98,
              damagedQuantity: 2,
            },
          ],
        },
        'comp-1',
      ),
    ).rejects.toThrow(/observación\/motivo/i);

    // Recepción válida con merma documentada guarda y sincroniza Etapas 11 y 12
    const saved = await confirmUc.execute(
      {
        receiptNumber: 'REC-EXP-2026-0004',
        declarationId: 'decl-1',
        warehouseCode: 'ALM-02',
        responsibleName: 'Almacén Central',
        items: [
          {
            productCode: 'COMP-01',
            commercialDescription: 'Microcontroladores',
            declaredQuantity: 100,
            receivedQuantity: 98,
            damagedQuantity: 3,
            discrepancyReason: '3 unidades con embalaje roto en descarga',
          },
        ],
      },
      'comp-1',
    );

    expect(saved.warehouseCode).toBe('ALM-02');
    expect(shipmentRepo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      expect.objectContaining({ stageIndex: 11, documentType: 'GUIA_RETIRO' }),
    );
    expect(shipmentRepo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      expect.objectContaining({ stageIndex: 12, documentType: 'ACTA_RECEPCION' }),
    );

    // Bloquea acta duplicada para la misma DAM
    goodsReceiptRepo.listByCompany.mockResolvedValueOnce([{ receiptNumber: 'REC-EXP-2026-0004' }]);
    await expect(
      confirmUc.execute(
        {
          receiptNumber: 'REC-EXP-2026-0004',
          declarationId: 'decl-1',
          responsibleName: 'Almacén Central',
          items: [
            {
              productCode: 'COMP-01',
              commercialDescription: 'Microcontroladores',
              declaredQuantity: 100,
              receivedQuantity: 100,
            },
          ],
        },
        'comp-1',
      ),
    ).rejects.toThrow(/Ya existe un Acta/i);
  });

  it('ApproveLandedCostSheetUseCase exige Acta, descuenta mermas para Kardex, pasa a COSTEADO y sincroniza Etapa 13', async () => {
    const landedCostRepo: any = {
      findLandedCostSheetByShipmentId: jest.fn().mockResolvedValue({
        id: 'sheet-1',
        shipment_id: 'ship-1',
        total_cif_pen: 2570.86,
        total_duties_pen: 0,
        total_local_expenses_pen: 200,
        total_inventory_cost_pen: 2770.86,
        status: 'PROVISIONAL',
        approved_by_accountant: false,
        shipment: {
          id: 'ship-1',
          shipment_number: 'EXP-2026-0004',
          declarations: [
            {
              id: 'decl-1',
              dua_number: '118-2026-10-822383',
              items: [
                {
                  id: 'item-1',
                  product_code: 'COMP-01',
                  commercial_description: 'Microcontroladores',
                  quantity: 100,
                  final_landed_cost_unit_pen: 27.7086,
                  destination_type: 'MERCADERIA',
                },
              ],
            },
          ],
        },
      }),
      saveLandedCostSheet: jest.fn().mockImplementation(async (d: any) => d),
    };
    const publisher: any = { publishCostApproved: jest.fn().mockResolvedValue(undefined) };
    const shipmentRepo: any = {
      updateShipmentStatus: jest.fn().mockResolvedValue({}),
      addEvent: jest.fn().mockResolvedValue({}),
      syncLinkedOrderFromShipment: jest.fn().mockResolvedValue(undefined),
    };
    const goodsReceiptRepo: any = {
      listByCompany: jest.fn().mockResolvedValue([]),
    };

    const approveUc = new ApproveLandedCostSheetUseCase(
      landedCostRepo,
      publisher,
      undefined,
      shipmentRepo,
      goodsReceiptRepo,
    );

    // Sin acta firmada no deja aprobar
    await expect(approveUc.execute({ shipmentId: 'ship-1' }, 'comp-1')).rejects.toThrow(
      /Acta de Recepción en Rampa/i,
    );

    // Con acta firmada en ALM-02 y 95 conformes (98 recibidas - 3 mermas)
    goodsReceiptRepo.listByCompany.mockResolvedValueOnce([
      {
        receiptNumber: 'REC-EXP-2026-0004',
        warehouseCode: 'ALM-02',
        items: [{ productCode: 'COMP-01', receivedQuantity: 98, damagedQuantity: 3 }],
      },
    ]);

    const res = await approveUc.execute({ shipmentId: 'ship-1' }, 'comp-1');
    expect(res.warehouseCode).toBe('ALM-02');
    expect(publisher.publishCostApproved).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          warehouseCode: 'ALM-02',
          costItems: [
            expect.objectContaining({
              productCode: 'COMP-01',
              quantity: 95,
            }),
          ],
        }),
      }),
    );
    expect(shipmentRepo.updateShipmentStatus).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      ShipmentStatus.COSTEADO,
    );
    expect(shipmentRepo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      expect.objectContaining({ stageIndex: 13, documentType: 'HOJA_COSTEO' }),
    );
  });

  it('NestCustomsEventPublisherAdapter espera la ejecución completa de listeners async', async () => {
    const adapter = new NestCustomsEventPublisherAdapter();
    let completed = false;
    adapter.on('customs.import_cost.approved', async () => {
      await new Promise((r) => setTimeout(r, 15));
      completed = true;
    });

    await adapter.publishCostApproved({
      eventName: 'customs.import_cost.approved',
      occurredAt: new Date(),
      payload: {
        companyId: 'c1',
        landedCostSheetId: 's1',
        version: 1,
        shipmentId: 'sh1',
        approvedAt: new Date(),
        totalCifPen: 100,
        totalDutiesPen: 0,
        totalLocalExpensesPen: 0,
        totalInventoryCostPen: 100,
        costItems: [],
      },
    } as any);

    expect(completed).toBe(true);
  });

  it('GetCustomsDeclarationByIdUseCase devuelve campos completos de cabecera y series para Paso 5.2', async () => {
    const customsRepo: any = {
      findDeclarationById: jest.fn().mockResolvedValue(
        new CustomsDeclarationEntity({
          id: 'decl-1',
          companyId: 'comp-1',
          shipmentId: 'ship-1',
          duaNumber: '118-2026-10-822383',
          customsAgencyCode: '118',
          regimeCode: '10',
          dispatchMode: '00',
          channel: 'VERDE',
          transportDocNumber: 'BL-001',
          manifestNumber: 'MAN-001',
          numerationDate: new Date('2026-12-09T12:00:00Z'),
          fobValueUsd: 538,
          freightValueUsd: 120,
          insuranceValueUsd: 15,
          cifValueUsd: 673,
          exchangeRate: 3.82,
          cifValuePen: 2570.86,
          adValoremRate: 6,
          adValoremAmountPen: 154.25,
          igvRate: 16,
          ipmRate: 2,
          igvIpmAmountPen: 490.52,
          perceptionRate: 3.5,
          perceptionAmountPen: 112.55,
          totalCustomsTaxesPen: 757.32,
          status: 'LIQUIDADO',
          items: [
            {
              itemOrder: 1,
              hsCode: '3208900000',
              productCode: 'PROD-1',
              commercialDescription: 'Pintura Esmalte Sintético',
              destinationType: 'MERCADERIA',
              quantity: 100,
              unitCode: 'GLI',
              netWeightKg: 350,
              grossWeightKg: 380,
              fobUnitUsd: 5.38,
              fobTotalUsd: 538,
              adValoremRate: 6,
            } as any,
          ],
        }),
      ),
    };

    const getDecUc = new GetCustomsDeclarationByIdUseCase(customsRepo);
    const detail = await getDecUc.execute('decl-1', 'comp-1');

    expect(detail.shipment_id).toBe('ship-1');
    expect(detail.cif_value_pen).toBe(2570.86);
    expect(detail.fob_value_usd).toBe(538);
    expect(detail.items[0]).toEqual(
      expect.objectContaining({
        series_order: 1,
        product_code: 'PROD-1',
        unit_code: 'GLI',
        net_weight_kg: 350,
        gross_weight_kg: 380,
        ad_valorem_rate: 6,
      }),
    );
  });

  it('AddLocalExpenseUseCase valida fecha futura, IGV > 18% y facturas duplicadas en el expediente', async () => {
    const landedCostRepo: any = {
      findLocalExpensesByShipmentId: jest.fn().mockResolvedValue([
        {
          id: 'exp-1',
          supplier_ruc: '20100070970',
          invoice_serial_number: 'F001-000123',
        },
      ]),
      addLocalExpense: jest.fn().mockImplementation(async (p: any) => ({ id: 'exp-2', ...p })),
    };
    const shipmentRepo: any = {
      findShipmentById: jest.fn().mockResolvedValue({ id: 'ship-1', company_id: 'comp-1' }),
    };

    const uc = new AddLocalExpenseUseCase(landedCostRepo, shipmentRepo);
    const futureDate = new Date(Date.now() + 86400000 * 5).toISOString().split('T')[0];

    await expect(
      uc.execute(
        {
          shipment_id: 'ship-1',
          supplier_ruc: '20100070970',
          supplier_name: 'APM Terminals',
          expense_concept: 'ALMACENAJE_PORTUARIO',
          invoice_serial_number: 'F001-000999',
          issue_date: futureDate,
          net_amount_pen: 100,
          igv_amount_pen: 18,
          is_capitalizable: true,
          proration_method: 'PESO_BRUTO',
        },
        'comp-1',
      ),
    ).rejects.toThrow(/futura/i);

    await expect(
      uc.execute(
        {
          shipment_id: 'ship-1',
          supplier_ruc: '20100070970',
          supplier_name: 'APM Terminals',
          expense_concept: 'ALMACENAJE_PORTUARIO',
          invoice_serial_number: 'F001-000999',
          issue_date: '2026-12-01',
          net_amount_pen: 100,
          igv_amount_pen: 25,
          is_capitalizable: true,
          proration_method: 'PESO_BRUTO',
        },
        'comp-1',
      ),
    ).rejects.toThrow(/18%/i);

    await expect(
      uc.execute(
        {
          shipment_id: 'ship-1',
          supplier_ruc: '20100070970',
          supplier_name: 'APM Terminals',
          expense_concept: 'ALMACENAJE_PORTUARIO',
          invoice_serial_number: 'f001-000123',
          issue_date: '2026-12-01',
          net_amount_pen: 100,
          igv_amount_pen: 18,
          is_capitalizable: true,
          proration_method: 'PESO_BRUTO',
        },
        'comp-1',
      ),
    ).rejects.toThrow(/ya fue vinculada/i);
  });

  it('LandedCostController.getEligibleInvoices excluye facturas ANULADA y CxP SUNAT (20131312955)', async () => {
    const prismaMock: any = {
      nationalPurchase: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const controller = new LandedCostController(
      {} as any,
      {} as any,
      {} as any,
      undefined,
      undefined,
      prismaMock,
    );

    await controller.getEligibleInvoices('comp-1');

    expect(prismaMock.nationalPurchase.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          company_id: 'comp-1',
          document_type_code: '01',
          status: { not: 'ANULADA' },
          supplier_doc_number: { not: '20131312955' },
        }),
      }),
    );
  });

  it('CalculateLandedCostDto no auto-aprueba por defecto y saveLandedCostSheet provisional mantiene el embarque sin COSTEADO', async () => {
    const dto = new CalculateLandedCostDto();
    expect(dto.approved_by_accountant).toBe(false);

    const txMock: any = {
      landedCostSheet: { upsert: jest.fn().mockResolvedValue({ id: 'sheet-prov' }) },
      customsItem: { update: jest.fn() },
      customsShipment: { update: jest.fn() },
    };
    const prismaMock: any = { $transaction: jest.fn(async (cb: any) => cb(txMock)) };
    const repo = new PrismaLandedCostRepository(prismaMock);

    await repo.saveLandedCostSheet({
      shipmentId: 'ship-1',
      totalCifPen: 2055.16,
      totalDutiesPen: 0,
      totalLocalExpensesPen: 0,
      totalInventoryCostPen: 2055.16,
      status: LandedCostStatus.PROVISIONAL,
      approvedByAccountant: false,
      itemsProration: [],
    });

    expect(txMock.landedCostSheet.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          status: LandedCostStatus.PROVISIONAL,
          approved_by_accountant: false,
          approved_at: null,
        }),
      }),
    );
    expect(txMock.customsShipment.update).not.toHaveBeenCalled();
  });

  it('RegisterDuaWizardUseCase sincroniza también Etapa 8 (Canal) cuando la DAM nace con canal distinto de PENDIENTE', async () => {
    const customsRepo: any = {
      saveDeclarationWithItemsAndKardex: jest.fn().mockResolvedValue({ id: 'decl-8' }),
    };
    const shipmentRepo: any = {
      findShipmentById: jest.fn().mockResolvedValue({
        id: 'ship-1',
        shipment_number: 'EXP-2026-0004',
        status: 'ARRIBADO',
        customs_broker_id: 'broker-1',
        declarations: [],
      }),
      updateShipmentStatus: jest.fn().mockResolvedValue({}),
      addEvent: jest.fn().mockResolvedValue({}),
      syncLinkedOrderFromShipment: jest.fn().mockResolvedValue(undefined),
    };
    const settlementRepo: any = {
      createSettlements: jest.fn().mockResolvedValue([]),
    };

    const uc = new RegisterDuaWizardUseCase(customsRepo, shipmentRepo, settlementRepo);
    await uc.execute(
      {
        shipment_id: 'ship-1',
        dua_number: '118-2026-10-822383',
        numeration_date: '2026-12-09',
        exchange_rate: 3.82,
        fob_value_usd: 500,
        freight_value_usd: 100,
        insurance_value_usd: 10,
        ad_valorem_rate: 0,
        channel: 'VERDE',
        items: [
          {
            item_order: 1,
            product_code: 'PIN-ANY-01',
            hs_code: '3208900000',
            commercial_description: 'Pintura Esmalte',
            quantity: 100,
            unit_code: 'GLI',
            fob_unit_usd: 5,
          },
        ],
      } as any,
      'comp-1',
    );

    expect(shipmentRepo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      expect.objectContaining({ stageIndex: 7, documentType: 'DAM_DUA' }),
    );
    expect(shipmentRepo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      expect.objectContaining({
        stageIndex: 8,
        documentType: 'ASIGNACION_CANAL',
        documentNumber: 'CANAL-VERDE-118-2026-10-822383',
      }),
    );
  });

  it('ApproveLandedCostSheetUseCase no marca DEFINITIVO ni COSTEADO si falla el ingreso a Inventario/Kardex', async () => {
    const landedCostRepo: any = {
      findLandedCostSheetByShipmentId: jest.fn().mockResolvedValue({
        id: 'sheet-err',
        shipment_id: 'ship-err',
        total_cif_pen: 2055.16,
        total_duties_pen: 0,
        total_local_expenses_pen: 0,
        total_inventory_cost_pen: 2055.16,
        approved_by_accountant: false,
        status: 'PROVISIONAL',
        shipment: {
          shipment_number: 'EXP-ERR',
          declarations: [{ id: 'decl-err', dua_number: '118-2026-10-999999', items: [] }],
        },
      }),
      saveLandedCostSheet: jest.fn(),
    };
    const publisher: any = {
      publishCostApproved: jest.fn().mockRejectedValue(new Error('Kardex rechazado')),
    };
    const shipmentRepo: any = {
      updateShipmentStatus: jest.fn(),
      addEvent: jest.fn(),
      syncLinkedOrderFromShipment: jest.fn(),
    };
    const goodsReceiptRepo: any = {
      listByCompany: jest.fn().mockResolvedValue([{ receiptNumber: 'REC-ERR', warehouseCode: 'ALM-01', items: [] }]),
    };

    const uc = new ApproveLandedCostSheetUseCase(
      landedCostRepo,
      publisher,
      undefined,
      shipmentRepo,
      goodsReceiptRepo,
    );

    await expect(uc.execute({ shipmentId: 'ship-err' }, 'comp-1')).rejects.toThrow(
      'Kardex rechazado',
    );
    expect(landedCostRepo.saveLandedCostSheet).not.toHaveBeenCalled();
    expect(shipmentRepo.updateShipmentStatus).not.toHaveBeenCalled();
    expect(shipmentRepo.syncLinkedOrderFromShipment).not.toHaveBeenCalled();
  });
});
