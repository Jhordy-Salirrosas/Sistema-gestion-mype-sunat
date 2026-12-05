import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { applyGlobalValidation } from '../../../src/main';
import { AuthGuard } from '../../../src/modules/auth/infrastructure/guards/authGuard';
import { InventoryMovementsController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryMovementsController';
import { RegisterManualMovementUseCase } from '../../../src/modules/inventory/application/use-cases/registerManualMovementUseCase';
import { ProcessImportCostOrderUseCase } from '../../../src/modules/inventory/application/use-cases/processImportCostOrderUseCase';
import { INVENTORY_WAREHOUSE_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryWarehouseRepositoryPort';
import { INVENTORY_PRODUCT_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryProductRepositoryPort';
import { INVENTORY_BALANCE_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryBalanceRepositoryPort';
import { INVENTORY_MOVEMENT_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryMovementRepositoryPort';
import { InventoryCostLayerService } from '../../../src/modules/inventory/application/services/inventoryCostLayerService';

describe('Inventory (Inventario) — Integración HTTP + Movimientos + Costeo', () => {
  let app: INestApplication;

  let currentBalance: any = null;
  const movementsStore: any[] = [];

  const warehouseRepo = {
    findByCode: jest.fn(async () => ({ id: 'wh-1', warehouseCode: 'ALM-01', description: 'Almacén Principal' })),
    ensureDefaultWarehouse: jest.fn(async () => ({ id: 'wh-1', warehouseCode: 'ALM-01', description: 'Almacén Principal' })),
  };

  const productRepo = {
    findBySku: jest.fn(async (sku: string) =>
      sku === 'LAP-01' ? { id: 'prod-1', companyId: 'comp-1', sku: 'LAP-01', description: 'Laptop' } : null,
    ),
    findOrCreateBySku: jest.fn(async (_c: string, sku: string, description: string) => ({
      id: 'prod-1',
      companyId: 'comp-1',
      sku,
      description,
    })),
  };

  const balanceRepo = {
    findByWarehouseAndProduct: jest.fn(async () => currentBalance),
    upsertBalance: jest.fn(async (entity: any) => {
      currentBalance = {
        id: 'bal-1',
        warehouseId: entity.warehouseId,
        productId: entity.productId,
        currentStock: entity.currentStock,
        averageUnitCost: entity.averageUnitCost,
        totalInventoryValue: entity.totalInventoryValue,
      };
      return currentBalance;
    }),
  };

  const movementRepo = {
    create: jest.fn(async (entity: any) => {
      const saved = { id: `mov-${movementsStore.length + 1}`, ...entity };
      movementsStore.push(saved);
      return saved;
    }),
    findBySourceReference: jest.fn(async (ref: string, op: string, prodId: string) =>
      movementsStore.find(
        (m) => m.sourceReferenceId === ref && m.operationTypeCode === op && m.productId === prodId,
      ) ?? null,
    ),
  };

  const costLayerMock = {
    metodo: jest.fn(async () => 'PROMEDIO' as const),
    bloquear: jest.fn(async () => undefined),
    registrarEntrada: jest.fn(async () => undefined),
    consumir: jest.fn(async () => []),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [InventoryMovementsController],
      providers: [
        RegisterManualMovementUseCase,
        ProcessImportCostOrderUseCase,
        { provide: INVENTORY_WAREHOUSE_REPOSITORY_PORT, useValue: warehouseRepo },
        { provide: INVENTORY_PRODUCT_REPOSITORY_PORT, useValue: productRepo },
        { provide: INVENTORY_BALANCE_REPOSITORY_PORT, useValue: balanceRepo },
        { provide: INVENTORY_MOVEMENT_REPOSITORY_PORT, useValue: movementRepo },
        { provide: InventoryCostLayerService, useValue: costLayerMock },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          const req = ctx.switchToHttp().getRequest();
          req.user = { userId: 'u-1', companyId: 'comp-1', role: 'ADMIN' };
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    applyGlobalValidation(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    currentBalance = null;
    movementsStore.length = 0;
    jest.clearAllMocks();
  });

  it('POST /api/v1/inventory/movements registra entrada y salida calculando CPP Móvil y bloqueando stock negativo', async () => {
    const entrada = await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({
        sku: 'LAP-01',
        direction: 'ENTRADA',
        operation_type_code: '02',
        quantity: 10,
        unit_cost: 100,
        warehouse_code: 'ALM-01',
      })
      .expect(201);

    expect(entrada.body.resultingStock).toBe(10);
    expect(entrada.body.resultingAverageCost).toBe(100);

    const salida = await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({
        sku: 'LAP-01',
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 4,
        warehouse_code: 'ALM-01',
      })
      .expect(201);

    expect(salida.body.resultingStock).toBe(6);
    expect(salida.body.totalCost).toBe(400);

    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({
        sku: 'LAP-01',
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 20,
        warehouse_code: 'ALM-01',
      })
      .expect(400);
  });

  it('POST /api/v1/inventory/movements rechaza SKU inexistente (404) y DTO inválido (400)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({
        sku: 'NO-EXISTE',
        direction: 'ENTRADA',
        operation_type_code: '02',
        quantity: 5,
        unit_cost: 50,
      })
      .expect(404);

    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({
        sku: 'LAP-01',
        direction: 'INVALIDA',
        operation_type_code: '02',
        quantity: -1,
      })
      .expect(400);
  });

  it('ProcessImportCostOrderUseCase omite ACTIVO_FIJO y garantiza idempotencia en reintento', async () => {
    const useCase = app.get(ProcessImportCostOrderUseCase);
    const cmd = {
      companyId: 'comp-1',
      shipmentId: 'EXP-2026-INT',
      damNumber: '118-2026-10-000123',
      items: [
        { sku: 'LAP-01', description: 'Laptop', receivedQuantity: 5, unitLandedCostPen: 2500, destinationType: 'MERCADERIA' as const },
        { sku: 'RACK-01', description: 'Rack Servidor', receivedQuantity: 1, unitLandedCostPen: 8000, destinationType: 'ACTIVO_FIJO' as const },
      ],
    };

    const first = await useCase.execute(cmd);
    expect(first.processedMovements).toBe(1);
    expect(first.skippedFixedAssets).toBe(1);

    const retry = await useCase.execute(cmd);
    expect(retry.processedMovements).toBe(0);
    expect(retry.alreadyProcessedCount).toBe(1);
  });
});
