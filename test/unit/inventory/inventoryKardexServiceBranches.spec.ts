import { BadRequestException } from '@nestjs/common';
import { InventoryKardexService } from '../../../src/modules/inventory/application/services/inventoryKardexService';

function createPrismaMock() {
  return {
    inventoryProduct: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    inventoryWarehouse: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([{ id: 'w1', warehouse_code: 'ALM-01' }]),
    },
    inventoryMovement: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    treasuryMovement: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      createMany: jest.fn().mockResolvedValue({ count: 3 }),
    },
    invoice: { findMany: jest.fn().mockResolvedValue([]) },
    nationalPurchase: { findMany: jest.fn().mockResolvedValue([]) },
    customsDeclaration: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

describe('InventoryKardexService (ramas completas)', () => {
  it('valida fechas, filtros inexistentes y getKardex en modo consolidado y por almacén', async () => {
    const prisma = createPrismaMock();
    const svc = new InventoryKardexService(prisma as never);

    await expect(svc.getKardex('c1', { startDate: 'bad' })).rejects.toThrow(BadRequestException);
    await expect(svc.getKardex('c1', { endDate: 'bad' })).rejects.toThrow(BadRequestException);
    await expect(svc.getKardex('c1', { startDate: '2026-10-10', endDate: '2026-10-01' })).rejects.toThrow(BadRequestException);

    // SKU o almacén inexistente
    const emptySku = await svc.getKardex('c1', { sku: 'NO-EXISTE' });
    expect(emptySku.movements).toEqual([]);

    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1' });
    const emptyWh = await svc.getKardex('c1', { sku: 'SKU1', warehouse: 'NO-WH' });
    expect(emptyWh.mode).toBe('WAREHOUSE');

    // Modo consolidado con saldo inicial, movimientos tipo 16, transferencias internas (21/22), entradas y salidas
    prisma.inventoryMovement.findMany
      .mockResolvedValueOnce([
        { product_id: 'p1', warehouse_id: 'w1', resulting_stock: 5, resulting_total_value: 50 },
        { product_id: 'p1', warehouse_id: 'w1', resulting_stock: 1, resulting_total_value: 10 }, // duplicado mismo key
      ])
      .mockResolvedValueOnce([
        { product_id: 'p1', warehouse_id: 'w1', quantity: 2, total_cost: 20, resulting_stock: 7, resulting_total_value: 70 },
        { product_id: 'p2', warehouse_id: 'w2', resulting_stock: 3, resulting_total_value: 30 },
      ])
      .mockResolvedValueOnce([
        {
          id: 'm1',
          warehouse_id: 'w1',
          movement_date: new Date('2026-10-05'),
          movement_number: 'M1',
          operation_type_code: '02',
          document_type_code: '01',
          document_serial: 'F001',
          document_number: '1',
          direction: 'ENTRADA',
          quantity: 10,
          unit_cost: 10,
          total_cost: 100,
          resulting_stock: 17,
          resulting_unit_cost: 10,
          resulting_total_value: 170,
          source_module: 'PURCHASES',
          product: { sku: 'SKU1', description: 'Prod 1', sunat_unit_code: 'NIU' },
          warehouse: { warehouse_code: 'ALM-01' },
        },
        {
          id: 'm2',
          warehouse_id: 'w1',
          movement_date: new Date('2026-10-06'),
          movement_number: 'M2',
          operation_type_code: '21',
          document_type_code: '09',
          document_serial: 'T001',
          document_number: '1',
          direction: 'ENTRADA',
          quantity: 4,
          unit_cost: 10,
          total_cost: 40,
          resulting_stock: 21,
          resulting_unit_cost: 10,
          resulting_total_value: 210,
          source_module: 'INVENTORY',
          product: null,
          warehouse: null,
        },
        {
          id: 'm3',
          warehouse_id: 'w1',
          movement_date: new Date('2026-10-07'),
          movement_number: 'M3',
          operation_type_code: '22',
          document_type_code: '09',
          document_serial: 'T001',
          document_number: '1',
          direction: 'SALIDA',
          quantity: 4,
          unit_cost: 10,
          total_cost: 40,
          resulting_stock: 17,
          resulting_unit_cost: 10,
          resulting_total_value: 170,
          source_module: 'INVENTORY',
          product: { sku: 'SKU1', description: 'Prod 1', sunat_unit_code: 'NIU' },
          warehouse: { warehouse_code: 'ALM-01' },
        },
        {
          id: 'm4',
          warehouse_id: 'w1',
          movement_date: new Date('2026-10-08'),
          movement_number: 'M4',
          operation_type_code: '999',
          document_type_code: '01',
          document_serial: 'F001',
          document_number: '2',
          direction: 'SALIDA',
          quantity: 2,
          unit_cost: 10,
          total_cost: 20,
          resulting_stock: 15,
          resulting_unit_cost: 10,
          resulting_total_value: 150,
          source_module: 'INVOICES',
          product: { sku: 'SKU1', description: 'Prod 1', sunat_unit_code: 'NIU' },
          warehouse: { warehouse_code: 'ALM-01' },
        },
      ]);
    prisma.inventoryMovement.count.mockResolvedValueOnce(10);

    const res = await svc.getKardex('c1', { startDate: '2026-10-01', endDate: '2026-10-31', document: '01', operation: '02' });
    expect(res.mode).toBe('CONSOLIDATED');
    expect(res.truncated).toBe(true);
    expect(res.internalTransfers.count).toBe(2);

    // Modo WAREHOUSE
    prisma.inventoryWarehouse.findFirst.mockResolvedValueOnce({ id: 'w1', warehouse_code: 'ALM-01' });
    prisma.inventoryMovement.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'm1', warehouse_id: 'w1', movement_date: new Date(), operation_type_code: '02', direction: 'ENTRADA', quantity: 5, unit_cost: 10, total_cost: 50, resulting_stock: 5, resulting_unit_cost: 10, resulting_total_value: 50 },
        { id: 'm2', warehouse_id: 'w1', movement_date: new Date(), operation_type_code: '01', direction: 'SALIDA', quantity: 2, unit_cost: 10, total_cost: 20, resulting_stock: 3, resulting_unit_cost: 10, resulting_total_value: 30 },
      ]);
    prisma.inventoryMovement.count.mockResolvedValueOnce(2);
    const whRes = await svc.getKardex('c1', { warehouse: 'ALM-01' });
    expect(whRes.mode).toBe('WAREHOUSE');
    expect(whRes.final.stock).toBe(3);
  });

  it('cubre getCashAndBanks (auto-sincronización y filtros) y getConsolidated', async () => {
    const prisma = createPrismaMock();
    const svc = new InventoryKardexService(prisma as never);

    await expect(svc.getCashAndBanks('c1', { direction: 'OTRO' })).rejects.toThrow(BadRequestException);

    // Auto-sincronización inicial cuando no hay registros
    prisma.invoice.findMany.mockResolvedValueOnce([
      { id: 'i1', fecha_emision: new Date('2026-10-01'), serie: 'F001', correlativo: 1, customer_legal_name: 'Cli', monto_total: 118, currency_code: 'PEN' },
    ]);
    prisma.nationalPurchase.findMany.mockResolvedValueOnce([
      { id: 'np1', issue_date: new Date('2026-10-02'), document_serial: 'F002', document_number: '2', supplier_name: 'Sup', purchase_number: 'C1', total_amount: 50, currency_code: 'PEN' },
    ]);
    prisma.customsDeclaration.findMany.mockResolvedValueOnce([
      { id: 'd1', created_at: new Date('2026-10-03'), customs_code: '118', declaration_year: 2026, regime_code: '10', dua_number: '123', total_customs_taxes_pen: 30 },
    ]);
    prisma.treasuryMovement.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'tm1', movement_date: new Date('2026-10-01'), direction: 'INGRESO', document_reference: 'F001-1', counterpart_name: 'Cli', concept: 'C', amount: 118, currency_code: 'PEN', payment_method: 'TRANSFERENCIA', bank_name: 'BCP', source_module: 'INVOICES' },
        { id: 'tm2', movement_date: new Date('2026-10-02'), direction: 'EGRESO', document_reference: 'F002-2', counterpart_name: 'Sup', concept: 'P', amount: 50, currency_code: 'PEN', payment_method: 'TRANSFERENCIA', bank_name: 'BCP', source_module: 'PURCHASES' },
      ]);

    const cash = await svc.getCashAndBanks('c1', {});
    expect(cash.totals.netBalance).toBe(68);
    expect(prisma.treasuryMovement.createMany).toHaveBeenCalled();

    // Con filtros
    prisma.treasuryMovement.findMany.mockResolvedValueOnce([]);
    await svc.getCashAndBanks('c1', { startDate: '2026-10-01', endDate: '2026-10-31', direction: 'INGRESO' });

    // getConsolidated
    prisma.inventoryProduct.findMany.mockResolvedValueOnce([
      {
        id: 'p1',
        sku: 'SKU1',
        description: 'Prod 1',
        sunat_unit_code: 'NIU',
        sunat_type_code: '01',
        balances: [{ current_stock: 10, average_unit_cost: 5, total_inventory_value: 50, warehouse: { warehouse_code: 'ALM-01', description: 'Principal' } }],
      },
      {
        id: 'p2',
        sku: 'SKU2',
        description: 'Prod 2',
        sunat_unit_code: 'NIU',
        sunat_type_code: '01',
        balances: [],
      },
    ]);
    const cons = await svc.getConsolidated('c1');
    expect(cons.totalProducts).toBe(2);
    expect(cons.totalStockGlobal).toBe(10);
  });
});
