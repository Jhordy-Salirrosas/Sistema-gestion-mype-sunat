import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InventoryOpeningService } from '../../../src/modules/inventory/application/services/inventoryOpeningService';

describe('CP-INV-03 | Registrar Saldo Inicial de Inventario (Op. 16)', () => {
  const companyId = 'comp-100';
  let mockPrisma: any;
  let service: InventoryOpeningService;

  beforeEach(() => {
    mockPrisma = {
      $executeRaw: jest.fn(),
      company: { findUnique: jest.fn(async () => ({ inventory_cost_method: 'PROMEDIO' })) },
      inventoryCostLayer: {
        findMany: jest.fn(async () => [{ id: 'layer', quantity_remaining: 100000, unit_cost: 1 }]),
        update: jest.fn(),
        create: jest.fn(async () => ({ id: 'layer-new' })),
      },
      accountingPeriod: { findFirst: jest.fn(async () => null) },
      accountingEntry: {
        findFirst: jest.fn(async () => null),
        create: jest.fn(async (args) => ({ id: 'entry-1', ...args.data })),
      },
      inventoryWarehouse: { findFirst: jest.fn() },
      inventoryProduct: { findFirst: jest.fn() },
      inventoryMovement: { findFirst: jest.fn(), create: jest.fn(async (args) => ({ id: 'mov-1', ...args.data })) },
      inventoryBalance: { findUnique: jest.fn(), upsert: jest.fn() },
      $transaction: jest.fn(async (cb) => cb(mockPrisma)),
    };
    service = new InventoryOpeningService(mockPrisma);
  });

  it('CP-INV-03-01 | Escenario principal: registra saldo inicial Op. 16 con documento y actualiza balance', async () => {
    mockPrisma.inventoryWarehouse.findFirst.mockResolvedValue({ id: 'wh-1', warehouse_code: 'ALM-01' });
    mockPrisma.inventoryProduct.findFirst.mockResolvedValue({
      id: 'prod-1',
      sku: 'CEM-001',
      description: 'Cemento Portland',
      is_service: false,
      is_inventory: true,
    });
    mockPrisma.inventoryMovement.findFirst.mockResolvedValue(null);
    mockPrisma.inventoryBalance.findUnique.mockResolvedValue(null);
    mockPrisma.inventoryBalance.upsert.mockResolvedValue({ stock_quantity: 50, average_cost: 28 });

    const res = await service.create(companyId, {
      warehouseCode: 'ALM-01',
      documentSerial: 'INV01',
      documentNumber: '000001',
      items: [{ sku: 'CEM-001', quantity: 50, unitCost: 28 }],
    });

    expect(res.items).toHaveLength(1);
    expect(res.items[0].resultingStock).toBe(50);
    expect(mockPrisma.inventoryBalance.upsert).toHaveBeenCalled();
  });

  it('CP-INV-03-02 | Escenario de error: rechaza SKUs repetidos (400) o almacén/producto inexistente (404)', async () => {
    await expect(
      service.create(companyId, {
        items: [
          { sku: 'SKU-1', quantity: 10, unitCost: 100 },
          { sku: 'SKU-1', quantity: 5, unitCost: 100 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.inventoryWarehouse.findFirst.mockResolvedValue(null);
    await expect(
      service.create(companyId, { warehouseCode: 'ALM-99', items: [{ sku: 'SKU-1', quantity: 10, unitCost: 100 }] }),
    ).rejects.toThrow(NotFoundException);
  });
});
