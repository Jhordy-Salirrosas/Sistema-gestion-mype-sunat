import { BadRequestException } from '@nestjs/common';
import { InventoryTransferService } from '../../../src/modules/inventory/application/services/inventoryTransferService';

describe('CP-INV-06 | Realizar Ajuste y Toma Física (Op. 28)', () => {
  const companyId = 'comp-100';
  let mockPrisma: any;
  let service: InventoryTransferService;

  beforeEach(() => {
    mockPrisma = {
      $executeRaw: jest.fn(),
      company: { findUnique: jest.fn(async () => ({ inventory_cost_method: 'PROMEDIO' })) },
      inventoryCostLayer: {
        findMany: jest.fn(async () => [{ id: 'layer', quantity_remaining: 100, unit_cost: 25 }]),
        update: jest.fn(),
        create: jest.fn(async () => ({ id: 'layer-new' })),
      },
      inventoryAdjustment: { findMany: jest.fn(), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      inventoryWarehouse: { findFirst: jest.fn().mockResolvedValue({ id: 'wh-1', warehouse_code: 'ALM-01' }) },
      inventoryProduct: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'prod-1',
          sku: 'SKU-1',
          description: 'Producto Toma Física',
          is_service: false,
          is_inventory: true,
        }),
      },
      inventoryBalance: { findUnique: jest.fn(), upsert: jest.fn() },
      inventoryMovement: { create: jest.fn() },
      accountingEntry: { findFirst: jest.fn().mockResolvedValue(null) },
      accountingRule: {
        findMany: jest.fn().mockResolvedValue([
          { line_order: 1, account_code: '659' },
          { line_order: 2, account_code: '201' },
          { line_order: 3, account_code: '759' },
        ]),
      },
      accountingMapping: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (cb) => cb(mockPrisma)),
    };
    service = new InventoryTransferService(mockPrisma);
  });

  it('CP-INV-06-01 | Escenario principal: registra ajuste de toma física (sobrante ENTRADA / faltante SALIDA Op. 28)', async () => {
    mockPrisma.inventoryBalance.findUnique.mockResolvedValue({ stock_quantity: 20, average_cost: 25, total_value: 500 });
    mockPrisma.inventoryAdjustment.create.mockResolvedValue({ id: 'adj-1', type: 'ENTRADA' });

    const res = await service.createAdjustment(companyId, {
      warehouseCode: 'ALM-01',
      type: 'ENTRADA',
      reason: 'Sobrante encontrado en conteo físico anual',
      items: [{ sku: 'SKU-1', quantity: 5, unitCost: 25 }],
    });
    expect(res.id).toBe('adj-1');
    expect(mockPrisma.inventoryMovement.create).toHaveBeenCalledTimes(1);
  });

  it('CP-INV-06-02 | Escenario de error: rechaza faltante (SALIDA) mayor al stock disponible en almacén', async () => {
    mockPrisma.inventoryBalance.findUnique.mockResolvedValue({ stock_quantity: 3, average_cost: 25, total_value: 75 });

    await expect(
      service.createAdjustment(companyId, {
        warehouseCode: 'ALM-01',
        type: 'SALIDA',
        reason: 'Merma física',
        items: [{ sku: 'SKU-1', quantity: 10 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
