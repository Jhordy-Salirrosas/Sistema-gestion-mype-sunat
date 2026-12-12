import { RegisterManualMovementUseCase } from '../../../src/modules/inventory/application/use-cases/registerManualMovementUseCase';
import { InventoryWarehouseEntity } from '../../../src/modules/inventory/domain/entities/inventoryWarehouseEntity';
import { InventoryProductEntity } from '../../../src/modules/inventory/domain/entities/inventoryProductEntity';
import { InventoryBalanceEntity } from '../../../src/modules/inventory/domain/entities/inventoryBalanceEntity';

describe('CP-INV-04 | Registrar Movimiento Manual de Inventario', () => {
  let useCase: RegisterManualMovementUseCase;
  let warehouseRepoMock: any;
  let productRepoMock: any;
  let balanceRepoMock: any;
  let movementRepoMock: any;

  const defaultWarehouse = new InventoryWarehouseEntity({
    id: 'wh-1',
    companyId: 'comp-100',
    warehouseCode: 'ALM-01',
    description: 'Almacén Central',
  });
  const product = new InventoryProductEntity({
    id: 'prod-1',
    companyId: 'comp-100',
    sku: 'MON-27',
    description: 'Monitor 27',
    sunatTypeCode: '01',
    sunatUnitCode: 'NIU',
  });

  beforeEach(() => {
    warehouseRepoMock = { findByCode: jest.fn().mockResolvedValue(defaultWarehouse), ensureDefaultWarehouse: jest.fn().mockResolvedValue(defaultWarehouse) };
    productRepoMock = { findBySku: jest.fn().mockResolvedValue(product) };
    balanceRepoMock = { findByWarehouseAndProduct: jest.fn().mockResolvedValue(null), upsertBalance: jest.fn().mockImplementation((b) => Promise.resolve(b)) };
    movementRepoMock = { create: jest.fn().mockImplementation((m) => Promise.resolve({ ...m, id: 'mov-1' })) };
    useCase = new RegisterManualMovementUseCase(warehouseRepoMock, productRepoMock, balanceRepoMock, movementRepoMock);
  });

  it('CP-INV-04-01 | Escenario principal: registra entrada manual (Op. 02) recalculando stock y CPP', async () => {
    const result = await useCase.execute(
      {
        sku: 'MON-27',
        direction: 'ENTRADA',
        operation_type_code: '02',
        quantity: 20,
        unit_cost: 600,
        document_type_code: '01',
        document_serial: 'F001',
        document_number: '1234',
      },
      'comp-100',
    );
    expect(result.resultingStock).toBe(20);
    expect(result.resultingAverageCost).toBe(600);
    expect(movementRepoMock.create).toHaveBeenCalled();
  });

  it('CP-INV-04-02 | Escenario alternativo: registra salida manual (Op. 01) reduciendo existencias al CPP vigente', async () => {
    balanceRepoMock.findByWarehouseAndProduct.mockResolvedValueOnce(
      new InventoryBalanceEntity({
        id: 'bal-1',
        companyId: 'comp-100',
        warehouseId: 'wh-1',
        productId: 'prod-1',
        currentStock: 20,
        averageUnitCost: 600,
        totalInventoryValue: 12000,
      }),
    );

    const result = await useCase.execute(
      { sku: 'MON-27', direction: 'SALIDA', operation_type_code: '01', quantity: 5 },
      'comp-100',
    );
    expect(result.resultingStock).toBe(15);
    expect(result.resultingTotalValue).toBe(9000);
  });

  it('CP-INV-04-03 | Escenario de error: rechaza salida cuando el stock en almacén es insuficiente', async () => {
    balanceRepoMock.findByWarehouseAndProduct.mockResolvedValueOnce(
      new InventoryBalanceEntity({
        id: 'bal-1',
        companyId: 'comp-100',
        warehouseId: 'wh-1',
        productId: 'prod-1',
        currentStock: 2,
        averageUnitCost: 600,
        totalInventoryValue: 1200,
      }),
    );

    await expect(
      useCase.execute({ sku: 'MON-27', direction: 'SALIDA', operation_type_code: '01', quantity: 10 }, 'comp-100'),
    ).rejects.toThrow();
  });
});
