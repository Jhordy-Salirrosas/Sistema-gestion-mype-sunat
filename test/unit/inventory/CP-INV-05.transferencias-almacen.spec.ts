import { BadRequestException, ConflictException } from '@nestjs/common';
import { InventoryTransferService } from '../../../src/modules/inventory/application/services/inventoryTransferService';

describe('CP-INV-05 | Transferir Mercadería entre Almacenes', () => {
  const companyId = 'comp-100';
  let mockPrisma: any;
  let service: InventoryTransferService;

  beforeEach(() => {
    mockPrisma = {
      $executeRaw: jest.fn(),
      company: { findUnique: jest.fn(async () => ({ inventory_cost_method: 'PROMEDIO' })) },
      inventoryCostLayer: {
        findMany: jest.fn(async () => [{ id: 'layer', quantity_remaining: 100000, unit_cost: 1 }]),
        update: jest.fn(),
        create: jest.fn(async () => ({ id: 'layer-new' })),
      },
      inventoryTransfer: { findMany: jest.fn(), findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
      inventoryAdjustment: { findMany: jest.fn() },
      inventoryWarehouse: { findFirst: jest.fn() },
      inventoryProduct: { findFirst: jest.fn() },
      inventoryBalance: { findUnique: jest.fn(), upsert: jest.fn() },
      inventoryMovement: { create: jest.fn() },
      accountingEntry: { findFirst: jest.fn().mockResolvedValue(null) },
      accountingRule: { findMany: jest.fn().mockResolvedValue([]) },
      accountingMapping: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (cb) => cb(mockPrisma)),
    };
    service = new InventoryTransferService(mockPrisma);
  });

  it('CP-INV-05-01 | Escenario principal: ejecuta transferencia atómica entre almacén origen y destino', async () => {
    mockPrisma.inventoryWarehouse.findFirst
      .mockResolvedValueOnce({ id: 'wh-1', warehouse_code: 'ALM-01' })
      .mockResolvedValueOnce({ id: 'wh-2', warehouse_code: 'ALM-02' });
    mockPrisma.inventoryProduct.findFirst.mockResolvedValue({
      id: 'prod-1',
      sku: 'CEM-001',
      description: 'Cemento',
      is_service: false,
      is_inventory: true,
    });
    mockPrisma.inventoryBalance.findUnique
      .mockResolvedValueOnce({ current_stock: 50, average_unit_cost: 28, total_inventory_value: 1400 })
      .mockResolvedValueOnce(null);
    mockPrisma.inventoryTransfer.create.mockResolvedValue({ id: 'trf-1', transfer_number: 'TRF-001' });

    const res = await service.createTransfer(companyId, {
      fromWarehouseCode: 'ALM-01',
      toWarehouseCode: 'ALM-02',
      items: [{ sku: 'CEM-001', quantity: 10 }],
    });
    expect(res.id).toBe('trf-1');
    expect(mockPrisma.inventoryMovement.create).toHaveBeenCalledTimes(2);
  });

  it('CP-INV-05-02 | Escenario de error: rechaza transferencia al mismo almacén (400) o número duplicado (409)', async () => {
    await expect(
      service.createTransfer(companyId, {
        fromWarehouseCode: 'ALM-01',
        toWarehouseCode: 'ALM-01',
        items: [{ sku: 'SKU-1', quantity: 5 }],
      }),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.inventoryTransfer.findFirst.mockResolvedValueOnce({ id: 'dup' });
    await expect(
      service.createTransfer(companyId, {
        fromWarehouseCode: 'ALM-01',
        toWarehouseCode: 'ALM-02',
        transferNumber: 'TRF-001',
        items: [{ sku: 'SKU-1', quantity: 5 }],
      }),
    ).rejects.toThrow(ConflictException);
  });
});
