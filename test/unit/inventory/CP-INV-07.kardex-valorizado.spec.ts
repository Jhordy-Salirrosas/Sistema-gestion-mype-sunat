import { FifoCostEngine } from '../../../src/modules/inventory/domain/rules/FifoCostEngine';
import { MovingWeightedAverageEngine } from '../../../src/modules/inventory/domain/rules/MovingWeightedAverageEngine';
import { InventoryKardexService } from '../../../src/modules/inventory/application/services/inventoryKardexService';

describe('CP-INV-07 | Consultar Kardex Valorizado y Reportes', () => {
  it('CP-INV-07-01 | Escenario principal: valoriza movimientos bajo Promedio Ponderado Móvil y FIFO por capas', () => {
    const mwaEntry1 = MovingWeightedAverageEngine.calculate({
      previousStock: 0,
      previousAverageCost: 0,
      previousTotalValue: 0,
      movementDirection: 'ENTRADA',
      quantity: 10,
      unitCost: 100,
    });
    expect(mwaEntry1.resultingAverageCost).toBe(100);
    expect(mwaEntry1.resultingTotalValue).toBe(1000);

    const fifo1 = FifoCostEngine.calculate({
      existingLayers: [],
      movementDirection: 'ENTRADA',
      quantity: 10,
      unitCost: 20,
      layerId: 'layer-1',
    });
    const fifo2 = FifoCostEngine.calculate({
      existingLayers: fifo1.updatedLayers,
      movementDirection: 'SALIDA',
      quantity: 4,
      unitCost: 0,
    });
    expect(fifo2.resultingStock).toBe(6);
    expect(fifo2.resultingTotalValue).toBe(120);
  });

  it('CP-INV-07-02 | Escenario alternativo: consulta kardex consolidado por almacén y formato documental 8e', async () => {
    const mockPrisma: any = {
      inventoryProduct: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      inventoryWarehouse: { findFirst: jest.fn().mockResolvedValue({ id: 'wh-1', warehouse_code: 'ALM-01' }), findMany: jest.fn().mockResolvedValue([]) },
      inventoryMovement: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'm1',
            movement_date: new Date('2026-12-01'),
            direction: 'ENTRADA',
            operation_type_code: '18',
            document_type_code: '50',
            document_serial: '118',
            document_number: '118-2026-10-001234',
            quantity: 100,
            unit_cost: 20.55,
            total_cost: 2055,
            resulting_stock: 100,
            resulting_unit_cost: 20.55,
            resulting_total_value: 2055,
            product: { sku: 'PIN-01', description: 'Pintura', sunat_unit_code: 'GLI' },
            warehouse: { warehouse_code: 'ALM-01', description: 'Central' },
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
      inventoryBalance: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new InventoryKardexService(mockPrisma);
    const res = await service.getKardex('comp-100', { warehouse: 'ALM-01' });
    expect(res.movements).toHaveLength(1);
    expect(res.movements[0].documentNumber).toBe('118-2026-10-001234');
  });

  it('CP-INV-07-03 | Escenario de error: rechaza salida FIFO mayor al stock disponible en capas', () => {
    expect(() =>
      FifoCostEngine.calculate({
        existingLayers: [{ layerId: 'l1', remainingQuantity: 2, unitCost: 10 }],
        movementDirection: 'SALIDA',
        quantity: 5,
        unitCost: 0,
      }),
    ).toThrow();
  });
});
