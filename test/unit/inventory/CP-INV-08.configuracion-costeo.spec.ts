import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { InventoryCostLayerService } from '../../../src/modules/inventory/application/services/inventoryCostLayerService';
import { InventoryKardexController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryKardexController';

describe('CP-INV-08 | Configurar Método de Costeo y Simular', () => {
  it('CP-INV-08-01 | Escenario principal: consulta y actualiza método de costeo (PROMEDIO / FIFO) por empresa', async () => {
    const prisma: any = {
      company: {
        findUnique: jest.fn().mockResolvedValue({ inventory_cost_method: 'FIFO' }),
        update: jest.fn().mockResolvedValue({ inventory_cost_method: 'PROMEDIO' }),
      },
      inventoryCostLayer: { findMany: jest.fn().mockResolvedValue([]) },
      inventoryBalance: { findMany: jest.fn().mockResolvedValue([{ total_inventory_value: 1500 }]) },
      inventoryProduct: { count: jest.fn().mockResolvedValue(5) },
      inventoryWarehouse: { count: jest.fn().mockResolvedValue(2) },
      inventoryMovement: { count: jest.fn().mockResolvedValue(10) },
    };
    const service = new InventoryCostLayerService(prisma);

    const config = await service.getCostConfig('c1');
    expect(config.currentMethod).toBe('FIFO');

    const updated = await service.updateCostMethod('c1', 'PROMEDIO');
    expect(updated.method).toBe('PROMEDIO');
  });

  it('CP-INV-08-02 | Escenario de error: rechaza método inválido o solicitud sin companyId en controlador', async () => {
    const prisma: any = { company: { findUnique: jest.fn(), update: jest.fn() } };
    const service = new InventoryCostLayerService(prisma);
    await expect(service.updateCostMethod('c1', 'LIFO' as any)).rejects.toThrow(BadRequestException);

    const controller = new InventoryKardexController({} as any, {} as any, service);
    expect(() => controller.getCostConfig(undefined)).toThrow(UnauthorizedException);
  });
});
