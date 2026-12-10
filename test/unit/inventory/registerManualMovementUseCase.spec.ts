import { RegisterManualMovementUseCase } from '../../../src/modules/inventory/application/use-cases/registerManualMovementUseCase';
import { InventoryWarehouseEntity } from '../../../src/modules/inventory/domain/entities/inventoryWarehouseEntity';
import { InventoryProductEntity } from '../../../src/modules/inventory/domain/entities/inventoryProductEntity';
import { InventoryBalanceEntity } from '../../../src/modules/inventory/domain/entities/inventoryBalanceEntity';

describe('RegisterManualMovementUseCase', () => {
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
    description: 'Monitor 27 Pulgadas',
  });

  beforeEach(() => {
    warehouseRepoMock = {
      findByCode: jest.fn().mockResolvedValue(defaultWarehouse),
      ensureDefaultWarehouse: jest.fn().mockResolvedValue(defaultWarehouse),
    };

    productRepoMock = {
      findBySku: jest.fn().mockResolvedValue(product),
    };

    balanceRepoMock = {
      findByWarehouseAndProduct: jest.fn().mockResolvedValue(null),
      upsertBalance: jest.fn().mockImplementation((b) => Promise.resolve(b)),
    };

    movementRepoMock = {
      create: jest.fn().mockImplementation((m) => Promise.resolve({ ...m, id: 'mov-1' })),
    };

    useCase = new RegisterManualMovementUseCase(
      warehouseRepoMock,
      productRepoMock,
      balanceRepoMock,
      movementRepoMock,
    );
  });

  it('registra una entrada por compra nacional (Tipo 02) con nuevo saldo y CPP', async () => {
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

    expect(result.quantity).toBe(20);
    expect(result.unitCost).toBe(600);
    expect(result.totalCost).toBe(12000);
    expect(result.resultingStock).toBe(20);
    expect(result.resultingAverageCost).toBe(600);
    expect(movementRepoMock.create).toHaveBeenCalled();
    expect(balanceRepoMock.upsertBalance).toHaveBeenCalled();
  });

  it('registra una salida por venta nacional (Tipo 01) reduciendo existencias', async () => {
    // Saldo previo: 20 unidades a 600 PEN = 12000 PEN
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
      {
        sku: 'MON-27',
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 5,
        document_type_code: '01',
        document_serial: 'F001',
        document_number: '9988',
      },
      'comp-100',
    );

    expect(result.quantity).toBe(5);
    expect(result.unitCost).toBe(600);
    expect(result.totalCost).toBe(3000);
    expect(result.resultingStock).toBe(15);
    expect(result.resultingAverageCost).toBe(600);
    expect(result.resultingTotalValue).toBe(9000);
  });

  it('rechaza una salida si no hay stock suficiente en almacén', async () => {
    balanceRepoMock.findByWarehouseAndProduct.mockResolvedValueOnce(
      new InventoryBalanceEntity({
        companyId: 'comp-100',
        warehouseId: 'wh-1',
        productId: 'prod-1',
        currentStock: 2,
        averageUnitCost: 600,
        totalInventoryValue: 1200,
      }),
    );

    await expect(
      useCase.execute(
        {
          sku: 'MON-27',
          direction: 'SALIDA',
          operation_type_code: '01',
          quantity: 10,
        },
        'comp-100',
      ),
    ).rejects.toThrow(/Stock insuficiente/);
  });

  it('usa las capas FIFO cuando la empresa tiene ese método', async () => {
    const costLayers = { bloquear: jest.fn(),
      metodo: jest.fn().mockResolvedValue('FIFO'),
      capas: jest.fn().mockResolvedValue([{ quantity: 10, unitCost: 100 }]),
      calcular: jest.fn().mockReturnValue({
        movementUnitCost: 100, movementTotalCost: 500, resultingStock: 5,
        resultingAverageCost: 100, resultingTotalValue: 500,
      }),
      consumir: jest.fn().mockResolvedValue(undefined),
      registrarEntrada: jest.fn(),
    };
    const fifoUseCase = new RegisterManualMovementUseCase(
      warehouseRepoMock, productRepoMock, balanceRepoMock, movementRepoMock, costLayers as never,
    );
    balanceRepoMock.findByWarehouseAndProduct.mockResolvedValue({
      currentStock: 10, averageUnitCost: 100, totalInventoryValue: 1000, id: 'b1',
    });
    await fifoUseCase.execute({ sku: 'MON-27', direction: 'SALIDA', operation_type_code: '01', quantity: 5 }, 'comp-100');
    expect(costLayers.consumir).toHaveBeenCalled();
  });

  it('consume capas simétricamente en SALIDA bajo PROMEDIO y valida almacén inexistente, servicio y coherencia Tabla 12', async () => {
    const costLayers = {
      bloquear: jest.fn(),
      metodo: jest.fn().mockResolvedValue('PROMEDIO'),
      capas: jest.fn(),
      calcular: jest.fn(),
      consumir: jest.fn().mockResolvedValue([{ quantity: 3, unitCost: 50 }]),
      registrarEntrada: jest.fn(),
    };
    const promUseCase = new RegisterManualMovementUseCase(
      warehouseRepoMock,
      productRepoMock,
      balanceRepoMock,
      movementRepoMock,
      costLayers as never,
    );
    balanceRepoMock.findByWarehouseAndProduct.mockResolvedValue({
      currentStock: 10,
      averageUnitCost: 50,
      totalInventoryValue: 500,
      id: 'b-prom',
    });

    const res = await promUseCase.execute(
      { sku: 'MON-27', direction: 'SALIDA', operation_type_code: '01', quantity: 3 },
      'comp-100',
    );
    expect(res.totalCost).toBe(150);
    expect(costLayers.consumir).toHaveBeenCalledWith('comp-100', 'wh-1', 'prod-1', 3);

    warehouseRepoMock.findByCode.mockResolvedValueOnce(null);
    await expect(
      promUseCase.execute(
        { warehouse_code: 'ALM-NO', sku: 'MON-27', direction: 'ENTRADA', operation_type_code: '28', quantity: 1, unit_cost: 10 },
        'comp-100',
      ),
    ).rejects.toThrow(/almacén/i);

    productRepoMock.findBySku.mockResolvedValueOnce(
      new InventoryProductEntity({
        id: 'srv-1',
        companyId: 'comp-100',
        sku: 'SRV-01',
        description: 'Servicio Flete',
        isService: true,
        isInventory: false,
      }),
    );
    await expect(
      promUseCase.execute(
        { sku: 'SRV-01', direction: 'ENTRADA', operation_type_code: '28', quantity: 1, unit_cost: 10 },
        'comp-100',
      ),
    ).rejects.toThrow(/servicio/i);

    await expect(
      promUseCase.execute(
        { sku: 'MON-27', direction: 'SALIDA', operation_type_code: '02', quantity: 1 },
        'comp-100',
      ),
    ).rejects.toThrow(/corresponde a una ENTRADA/i);
  });

  it('genera asiento contable automático en movimiento manual directo y omite si viene con source_reference_id', async () => {
    const accounting = { execute: jest.fn().mockResolvedValue({ id: 'entry-manual-1' }) };
    const useCaseWithAccounting = new RegisterManualMovementUseCase(
      warehouseRepoMock,
      productRepoMock,
      balanceRepoMock,
      movementRepoMock,
      undefined,
      undefined,
      accounting as never,
    );

    balanceRepoMock.findByWarehouseAndProduct.mockResolvedValueOnce(
      new InventoryBalanceEntity({
        id: 'bal-1',
        companyId: 'comp-100',
        warehouseId: 'wh-1',
        productId: 'prod-1',
        currentStock: 10,
        averageUnitCost: 50,
        totalInventoryValue: 500,
      }),
    );

    const outRes = await useCaseWithAccounting.execute(
      {
        sku: 'MON-27',
        direction: 'SALIDA',
        operation_type_code: '13',
        quantity: 2,
        movement_date: '2026-11-10',
      },
      'comp-100',
    );

    expect(outRes.accountingEntryId).toBe('entry-manual-1');
    expect(accounting.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceModule: 'INVENTORY',
        journalCode: 'OPV',
        period: '2026-11',
        lines: expect.arrayContaining([
          expect.objectContaining({ accountCode: '659', debitAmount: 100 }),
          expect.objectContaining({ accountCode: '20111', creditAmount: 100 }),
        ]),
      }),
    );

    accounting.execute.mockClear();
    await useCaseWithAccounting.execute(
      {
        sku: 'MON-27',
        direction: 'ENTRADA',
        operation_type_code: '05',
        quantity: 1,
        unit_cost: 50,
        source_reference_id: 'NC01-0001',
      },
      'comp-100',
    );
    expect(accounting.execute).not.toHaveBeenCalled();
  });

  it('resuelve cuentas contables según operación SUNAT y rechaza fechas o códigos incompatibles', async () => {
    const accounting = { execute: jest.fn().mockResolvedValue({ id: 'entry-op' }) };
    const uc = new RegisterManualMovementUseCase(
      warehouseRepoMock,
      productRepoMock,
      balanceRepoMock,
      movementRepoMock,
      undefined,
      undefined,
      accounting as never,
    );

    await expect(
      uc.execute({ sku: 'MON-27', direction: 'ENTRADA', operation_type_code: '01', quantity: 1, unit_cost: 10 }, 'comp-100'),
    ).rejects.toThrow(/corresponde a una SALIDA/i);

    await expect(
      uc.execute(
        { sku: 'MON-27', direction: 'ENTRADA', operation_type_code: '02', quantity: 1, unit_cost: 10, movement_date: 'fecha-invalida' },
        'comp-100',
      ),
    ).rejects.toThrow(/fecha del movimiento no es válida/i);

    for (const [opCode, creditAccount] of [
      ['19', '711'],
      ['02', '4212'],
      ['16', '5011'],
      ['99', '759'],
    ] as const) {
      accounting.execute.mockClear();
      await uc.execute(
        { sku: 'MON-27', direction: 'ENTRADA', operation_type_code: opCode, quantity: 1, unit_cost: 20, notes: 'Nota' },
        'comp-100',
      );
      expect(accounting.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          lines: expect.arrayContaining([expect.objectContaining({ creditAmount: 20, accountCode: creditAccount })]),
        }),
      );
    }

    balanceRepoMock.findByWarehouseAndProduct.mockResolvedValue({
      currentStock: 10,
      averageUnitCost: 20,
      totalInventoryValue: 200,
      id: 'b-op',
    });

    for (const [opCode, debitAccount] of [
      ['10', '6111'],
      ['25', '4212'],
      ['01', '69111'],
    ] as const) {
      accounting.execute.mockClear();
      await uc.execute({ sku: 'MON-27', direction: 'SALIDA', operation_type_code: opCode, quantity: 1 }, 'comp-100');
      expect(accounting.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          lines: expect.arrayContaining([expect.objectContaining({ debitAmount: 20, accountCode: debitAccount })]),
        }),
      );
    }
  });
});

