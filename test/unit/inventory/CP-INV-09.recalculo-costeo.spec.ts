import { UnauthorizedException } from '@nestjs/common';
import { InventoryCostLayerService } from '../../../src/modules/inventory/application/services/inventoryCostLayerService';
import { InventoryKardexController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryKardexController';

describe('CP-INV-09 | Recalcular Costeo Integral', () => {
  it('CP-INV-09-01 | Escenario principal: ejecuta recálculo integral de capas de costo y saldos de inventario', async () => {
    const prisma: any = {
      $executeRaw: jest.fn(),
      company: { findUnique: jest.fn().mockResolvedValue({ inventory_cost_method: 'FIFO' }) },
      inventoryCostLayer: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'l-new' }),
        update: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      inventoryMovement: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'm1',
            warehouse_id: 'w1',
            product_id: 'p1',
            direction: 'ENTRADA',
            quantity: 10,
            unit_cost: 50,
            total_cost: 500,
            movement_date: new Date('2026-12-01'),
          },
        ]),
        update: jest.fn().mockResolvedValue({}),
      },
      inventoryBalance: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    const service = new InventoryCostLayerService(prisma);

    const res = await service.recalculateCosting('c1');
    expect(res.movementsCount).toBe(1);
    expect(prisma.inventoryBalance.upsert).toHaveBeenCalled();
  });

  it('CP-INV-09-02 | Escenario de error: bloquea recálculo integral cuando falta companyId', () => {
    const controller = new InventoryKardexController({} as any, {} as any, {} as any);
    expect(() => controller.recalculateCosting(undefined, {})).toThrow(UnauthorizedException);
  });
});
