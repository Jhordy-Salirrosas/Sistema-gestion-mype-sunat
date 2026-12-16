import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PurchasesService } from '../../../src/modules/purchases/application/services/purchasesService';

describe('PurchasesService - Import Orders Integration', () => {
  let service: PurchasesService;
  let prismaMock: any;

  beforeEach(() => {
    prismaMock = {
      nationalPurchase: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      importOrder: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      accountingRule: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      accountingEntry: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      localExpenseInvoice: {
        create: jest.fn(),
      },
    };

    service = new PurchasesService(prismaMock as any);
  });

  describe('listPurchases', () => {
    it('debe combinar y ordenar compras nacionales y órdenes de importación', async () => {
      const natPurchase = {
        id: 'nat-1',
        company_id: 'c-1',
        purchase_number: 'COM-001',
        issue_date: new Date('2026-11-01'),
        total_amount: 1000,
        items: [],
      };

      const importOrderArrived = {
        id: 'imp-1',
        company_id: 'c-1',
        order_number: 'OC-2026-001',
        issue_date: new Date('2026-11-05'),
        total_fob: 5000,
        total_cif: 5800,
        incoterm: 'FOB',
        current_stage_index: 12,
        status: 'APROBADA',
        supplier_tax_id: 'CN12345',
        supplier_name: 'China Supplier',
        items: [
          {
            id: 'it-1',
            product_code: 'POR-120',
            description: 'Porcelanato',
            quantity: 200,
            unit_price_fob: 25,
            total_fob: 5000,
          },
        ],
      };

      const importOrderPending = {
        id: 'imp-2',
        company_id: 'c-1',
        order_number: 'OC-2026-002',
        issue_date: new Date('2026-11-03'),
        total_fob: 2000,
        total_cif: 0,
        incoterm: 'EXW',
        current_stage_index: 5,
        status: 'EN_PROCESO',
        supplier_country: 'US',
        supplier_name: 'US Supplier',
        items: [],
      };

      prismaMock.nationalPurchase.findMany.mockResolvedValue([natPurchase]);
      prismaMock.importOrder.findMany.mockResolvedValue([importOrderArrived, importOrderPending]);

      const result = await service.listPurchases('c-1');

      expect(result).toHaveLength(3);
      // El más reciente primero: 2026-11-05 (imp-1), luego 2026-11-03 (imp-2), luego 2026-11-01 (nat-1)
      expect(result[0].purchase_number).toBe('OC-2026-001');
      expect(result[0].reception_status).toBe('RECIBIDA');
      expect(result[0].total_amount).toBe(5800);
      expect(result[0].items[0].received_quantity).toBe(200);

      expect(result[1].purchase_number).toBe('OC-2026-002');
      expect(result[1].reception_status).toBe('PENDIENTE');
      expect(result[1].total_amount).toBe(2000);

      expect(result[2].purchase_number).toBe('COM-001');
    });
  });

  describe('getPurchaseById', () => {
    it('debe retornar compra nacional si se encuentra', async () => {
      prismaMock.nationalPurchase.findFirst.mockResolvedValue({
        id: 'nat-1',
        purchase_number: 'COM-001',
      });

      const res = await service.getPurchaseById('c-1', 'nat-1');
      expect(res.purchase_number).toBe('COM-001');
      expect(prismaMock.importOrder.findFirst).not.toHaveBeenCalled();
    });

    it('debe retornar orden de importación mapeada si la compra nacional no existe', async () => {
      prismaMock.nationalPurchase.findFirst.mockResolvedValue(null);
      prismaMock.importOrder.findFirst.mockResolvedValue({
        id: 'imp-1',
        company_id: 'c-1',
        order_number: 'OC-2026-001',
        issue_date: new Date('2026-11-05'),
        total_fob: 5000,
        total_cif: 5800,
        incoterm: 'FOB',
        current_stage_index: 14,
        status: 'APROBADA',
        supplier_name: 'China Supplier',
        items: [
          {
            id: 'it-1',
            product_code: 'POR-120',
            description: 'Porcelanato',
            quantity: 200,
            unit_price_fob: 25,
            total_fob: 5000,
          },
        ],
        documents: [{ id: 'doc-1', file_name: 'proforma.pdf', storage_url: 'http://doc.pdf' }],
      });

      const res = await service.getPurchaseById('c-1', 'imp-1');
      expect(res.purchase_number).toBe('OC-2026-001');
      expect(res.status).toBe('PENDIENTE');
      expect(res.is_import_order).toBe(true);
      expect(res.reception_status).toBe('RECIBIDA');
      expect(res.documents).toHaveLength(1);
      expect(res.items[0].received_quantity).toBe(200);
    });

    it('debe lanzar NotFoundException si no existe ni compra nacional ni orden de importación', async () => {
      prismaMock.nationalPurchase.findFirst.mockResolvedValue(null);
      prismaMock.importOrder.findFirst.mockResolvedValue(null);

      await expect(service.getPurchaseById('c-1', 'missing-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('confirmImportPurchase y acciones sobre pedidos al exterior', () => {
    it('confirma compra exterior en PENDIENTE_COMPRA, registra pago en tesorería y la promueve a APROBADA', async () => {
      const pendingOrder = {
        id: 'imp-pending-1',
        company_id: 'c-1',
        order_number: 'OC-2026-0010',
        supplier_name: 'Silicon Valley Components Inc.',
        currency_code: 'USD',
        total_fob: 356,
        total_cif: 538,
        paid_amount: 0,
        status: 'PENDIENTE_COMPRA',
        current_stage_index: 0,
        proforma_number: 'PIN-001',
        items: [],
        documents: [],
      };

      const txMock = {
        treasuryMovement: { create: jest.fn().mockResolvedValue({ id: 'mov-ext-1' }) },
        importOrder: {
          update: jest.fn().mockResolvedValue({ ...pendingOrder, status: 'APROBADA', paid_amount: 538 }),
        },
        importOrderStageHistory: { create: jest.fn().mockResolvedValue({ id: 'hist-1' }) },
        importOrderDocument: { create: jest.fn().mockResolvedValue({ id: 'doc-1' }) },
      };

      prismaMock.importOrder.findFirst.mockResolvedValue(pendingOrder);
      prismaMock.$transaction = jest.fn(async (cb: any) => cb(txMock));

      const res = await service.confirmImportPurchase(
        'c-1',
        'imp-pending-1',
        {
          purchaseDocNumber: 'SWIFT-2026-88',
          paidAmount: 538,
          paymentMethod: 'TRANSFERENCIA',
          bankName: 'BCP USD',
          purchaseDocUrl: 'https://storage/swift.pdf',
          documentFileName: 'swift.pdf',
        },
        'encargado.compras',
      );

      expect(txMock.treasuryMovement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            direction: 'EGRESO',
            source_reference_id: 'OC-2026-0010',
            amount: 538,
          }),
        }),
      );
      expect(txMock.importOrder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'imp-pending-1' },
          data: expect.objectContaining({
            status: 'APROBADA',
            current_stage_index: 1,
            paid_amount: 538,
            purchase_doc_number: 'SWIFT-2026-88',
          }),
        }),
      );
      expect(txMock.importOrderStageHistory.create).toHaveBeenCalled();
      expect(txMock.importOrderDocument.create).toHaveBeenCalled();
      expect(res.importOrderStatus).toBe('APROBADA');
      expect(res.status).toBe('PAGADA');
      expect(res.balance).toBe(0);
    });

    it('rechaza receivePurchase nacional sobre un pedido al exterior con mensaje claro', async () => {
      prismaMock.nationalPurchase.findFirst.mockResolvedValue(null);
      prismaMock.importOrder.findFirst.mockResolvedValue({ id: 'imp-1' });

      await expect(service.receivePurchase('c-1', 'imp-1', {})).rejects.toThrow(BadRequestException);
    });

    it('enriquece la cuenta bancaria destino del proveedor internacional en listPurchases y getPurchaseById', async () => {
      prismaMock.nationalPurchase.findMany.mockResolvedValue([]);
      prismaMock.importOrder.findMany.mockResolvedValue([
        {
          id: 'imp-bank-1',
          company_id: 'c-1',
          order_number: 'OC-2026-0055',
          issue_date: new Date('2026-12-09'),
          total_fob: 356,
          total_cif: 538,
          incoterm: 'FOB',
          status: 'PENDIENTE_COMPRA',
          current_stage_index: 0,
          supplier_tax_id: 'US942857193',
          supplier_name: 'Silicon Valley Components Inc.',
          items: [],
          documents: [],
        },
      ]);
      prismaMock.businessPartner = {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'bp-1',
            doc_number: 'US942857193',
            legal_name: 'Silicon Valley Components Inc.',
            bank_accounts: [
              {
                bank_name: 'JPMorgan Chase Bank',
                swift: 'CHASUS33',
                account_number: 'CHASE-US-123456789',
                currency_code: 'USD',
              },
            ],
          },
        ]),
      };

      const rows = await service.listPurchases('c-1');
      expect(rows[0].supplier_bank_name).toBe('JPMorgan Chase Bank');
      expect(rows[0].supplier_bank_swift).toBe('CHASUS33');
      expect(rows[0].supplier_bank_account).toBe('CHASE-US-123456789');
    });

    it('enriquece cuenta desde foreignSupplier, cubre estados de pedido, listPayments, cancelPurchase y sync aduanero al pagar CxP', async () => {
      prismaMock.nationalPurchase.findMany.mockResolvedValue([]);
      prismaMock.importOrder.findMany.mockResolvedValue([
        {
          id: 'imp-fs',
          company_id: 'c-1',
          order_number: 'OC-FS-1',
          issue_date: new Date('2026-12-09'),
          total_fob: 1000,
          total_cif: 0,
          paid_amount: 400,
          status: 'APROBADA',
          supplier_id: 'fs-1',
          supplier_name: 'FS Co',
          items: [],
          documents: [],
        },
        {
          id: 'imp-canc',
          company_id: 'c-1',
          order_number: 'OC-CANC',
          issue_date: new Date('2026-12-08'),
          total_fob: 1000,
          total_cif: 1000,
          paid_amount: 1000,
          status: 'CANCELADA',
          supplier_name: 'Canc Co',
          items: [],
          documents: [],
        },
      ]);
      prismaMock.foreignSupplier = {
        findMany: jest.fn().mockResolvedValue([
          { id: 'fs-1', bank_name: 'HSBC HK', swift_code: 'HSBCHKHH', bank_account: 'HK-999', default_currency: 'USD' },
        ]),
      };

      const rows = await service.listPurchases('c-1');
      expect(rows[0].status).toBe('PAGO_PARCIAL');
      expect(rows[0].supplier_bank_name).toBe('HSBC HK');
      expect(rows[1].status).toBe('ANULADA');

      // listPayments en importOrder
      prismaMock.nationalPurchase.findFirst.mockResolvedValueOnce(null);
      prismaMock.importOrder.findFirst.mockResolvedValueOnce({ order_number: 'OC-FS-1' });
      prismaMock.treasuryMovement = { findMany: jest.fn().mockResolvedValue([{ id: 'tm-1', movement_date: new Date(), amount: 400, payment_method: 'TRANSFERENCIA' }]) };
      expect(await service.listPayments('c-1', 'imp-fs')).toHaveLength(1);

      prismaMock.nationalPurchase.findFirst.mockResolvedValueOnce(null);
      prismaMock.importOrder.findFirst.mockResolvedValueOnce(null);
      await expect(service.listPayments('c-1', 'missing')).rejects.toThrow(NotFoundException);

      // cancelPurchase en importOrder (validaciones y éxito)
      prismaMock.nationalPurchase.findFirst.mockResolvedValue(null);
      prismaMock.importOrder.findFirst.mockResolvedValueOnce(null);
      await expect(service.cancelPurchase('c-1', 'missing')).rejects.toThrow(NotFoundException);

      prismaMock.importOrder.findFirst.mockResolvedValueOnce({ id: 'imp-c', status: 'CANCELADA' });
      await expect(service.cancelPurchase('c-1', 'imp-c')).rejects.toThrow(BadRequestException);

      prismaMock.importOrder.findFirst.mockResolvedValueOnce({ id: 'imp-p', status: 'APROBADA', paid_amount: 10 });
      await expect(service.cancelPurchase('c-1', 'imp-p')).rejects.toThrow(BadRequestException);

      prismaMock.importOrder.findFirst.mockResolvedValueOnce({ id: 'imp-s', status: 'APROBADA', paid_amount: 0, shipment_id: 'sh-1' });
      await expect(service.cancelPurchase('c-1', 'imp-s')).rejects.toThrow(BadRequestException);

      prismaMock.importOrder.findFirst.mockResolvedValueOnce({ id: 'imp-ok', order_number: 'OC-OK', status: 'APROBADA', paid_amount: 0, current_stage_index: 1, items: [], documents: [] });
      prismaMock.importOrder.update = jest.fn().mockResolvedValue({ id: 'imp-ok', order_number: 'OC-OK', status: 'CANCELADA', total_fob: 100, total_cif: 100, items: [], documents: [] });
      const cancelled = await service.cancelPurchase('c-1', 'imp-ok');
      expect(cancelled.status).toBe('ANULADA');

      // confirmImportPurchase validaciones y fallo contable no bloqueante
      prismaMock.importOrder.findFirst.mockResolvedValueOnce(null);
      await expect(service.confirmImportPurchase('c-1', 'missing', {})).rejects.toThrow(NotFoundException);
      prismaMock.importOrder.findFirst.mockResolvedValueOnce({ id: 'imp-c', status: 'CANCELADA' });
      await expect(service.confirmImportPurchase('c-1', 'imp-c', {})).rejects.toThrow(BadRequestException);
      prismaMock.importOrder.findFirst.mockResolvedValueOnce({ id: 'imp-ok', status: 'APROBADA', total_fob: 100, total_cif: 100, paid_amount: 0 });
      await expect(service.confirmImportPurchase('c-1', 'imp-ok', { paidAmount: 500 })).rejects.toThrow(BadRequestException);

      // payPurchase sobre compra nacional vinculada a liquidación aduanera (Canal VERDE)
      const purchaseRec = {
        id: 'nat-cda-1',
        purchase_number: 'COM-CDA-1',
        document_serial: 'CDA',
        document_number: '118260010',
        supplier_name: 'SUNAT',
        total_amount: 500,
        paid_amount: 0,
        credit_amount: 0,
        status: 'PENDIENTE',
      };
      prismaMock.nationalPurchase.findFirst.mockResolvedValueOnce(purchaseRec);
      prismaMock.purchaseInstallment = { findMany: jest.fn().mockResolvedValue([]) };
      prismaMock.customsSettlement = {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              id: 'sett-1',
              declaration_id: 'decl-1',
              cda_number: '118260010',
              amount_pen: 500,
              declaration: { shipment_id: 'ship-1', dua_number: '118-2026-10-0001', channel: 'VERDE' },
            },
          ])
          .mockResolvedValueOnce([{ id: 'sett-1', status: 'PAGADA' }]),
        update: jest.fn().mockResolvedValue({}),
      };
      prismaMock.customsShipmentEvent = { create: jest.fn().mockResolvedValue({}) };
      prismaMock.customsShipment = { updateMany: jest.fn().mockResolvedValue({}) };
      prismaMock.importOrder.findFirst.mockResolvedValue({ id: 'ord-1', current_stage_index: 8 });
      prismaMock.importOrderDocument = { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) };
      prismaMock.$transaction = jest.fn(async (cb) =>
        cb({
          $queryRaw: jest.fn().mockResolvedValue([{ locked: 1 }]),
          treasuryMovement: { create: jest.fn().mockResolvedValue({ id: 'tm-cda' }) },
          nationalPurchase: {
            findFirst: jest.fn().mockResolvedValue(purchaseRec),
            update: jest.fn().mockResolvedValue({}),
          },
        }),
      );

      const paidRes = await service.payPurchase('c-1', 'nat-cda-1', { amount: 500, bankName: '002', referenceNumber: 'OP-1' });
      expect(paidRes.customsSync).toEqual({ syncedCount: 1, levanteGranted: true });
      expect(prismaMock.customsShipment.updateMany).toHaveBeenCalled();

      // payPurchase sobre importOrder directamente (monto <= 0 rechazado y luego pago con asiento no bloqueante fallido)
      const accountingMock = { execute: jest.fn().mockRejectedValue(new Error('período cerrado')) };
      const svcWithAcc = new PurchasesService(prismaMock as any, accountingMock as any);
      prismaMock.nationalPurchase.findFirst.mockResolvedValue(null);
      prismaMock.importOrder.findFirst.mockResolvedValueOnce(null);
      await expect(svcWithAcc.payPurchase('c-1', 'missing', { amount: 10 })).rejects.toThrow(NotFoundException);

      prismaMock.importOrder.findFirst.mockResolvedValue({
        id: 'imp-pay-1',
        order_number: 'OC-PAY-1',
        status: 'APROBADA',
        current_stage_index: 1,
        total_fob: 100,
        total_cif: 100,
        paid_amount: 0,
        currency_code: 'USD',
        supplier_name: 'Supplier',
        items: [],
        documents: [],
      });
      await expect(svcWithAcc.payPurchase('c-1', 'imp-pay-1', { amount: 0 })).rejects.toThrow(BadRequestException);

      prismaMock.accountingRule.findMany.mockResolvedValueOnce([
        { line_order: 1, account_code: '4212' },
        { line_order: 2, account_code: '1041' },
      ]);
      prismaMock.$transaction = jest.fn(async (cb) =>
        cb({
          treasuryMovement: { create: jest.fn().mockResolvedValue({ id: 'tm-err' }) },
          importOrder: { update: jest.fn().mockResolvedValue({ id: 'imp-pay-1', status: 'APROBADA', items: [], documents: [] }) },
        }),
      );
      const paidImp = await svcWithAcc.payPurchase('c-1', 'imp-pay-1', { amount: 100, paymentMethod: 'TRANSFERENCIA' });
      expect(paidImp.status).toBe('PAGADA');
      expect(accountingMock.execute).toHaveBeenCalled();
    });
  });
});
