import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { applyGlobalValidation } from '../../../src/main';
import { AuthGuard } from '../../../src/modules/auth/infrastructure/guards/authGuard';
import { InventoryMovementsController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryMovementsController';
import { RegisterManualMovementUseCase } from '../../../src/modules/inventory/application/use-cases/registerManualMovementUseCase';
import { INVENTORY_WAREHOUSE_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryWarehouseRepositoryPort';
import { INVENTORY_PRODUCT_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryProductRepositoryPort';
import { INVENTORY_BALANCE_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryBalanceRepositoryPort';
import { INVENTORY_MOVEMENT_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryMovementRepositoryPort';
import { InventoryCostLayerService } from '../../../src/modules/inventory/application/services/inventoryCostLayerService';

describe('Caja Negra — Módulo de Inventario (Valores Límite y Tabla de Decisiones)', () => {
  let app: INestApplication;
  let currentBalance: any = null;

  const warehouseRepo = {
    findByCode: jest.fn(async () => ({ id: 'wh-1', warehouseCode: 'ALM-01', description: 'Principal' })),
    ensureDefaultWarehouse: jest.fn(async () => ({ id: 'wh-1', warehouseCode: 'ALM-01', description: 'Principal' })),
  };

  const productRepo = {
    findBySku: jest.fn(async (sku: string) =>
      sku === 'PROD-BB-01' ? { id: 'p-1', companyId: 'comp-1', sku: 'PROD-BB-01', description: 'Producto Caja Negra' } : null,
    ),
  };

  const balanceRepo = {
    findByWarehouseAndProduct: jest.fn(async () => currentBalance),
    upsertBalance: jest.fn(async (b: any) => {
      currentBalance = {
        id: 'bal-1',
        warehouseId: b.warehouseId,
        productId: b.productId,
        currentStock: b.currentStock,
        averageUnitCost: b.averageUnitCost,
        totalInventoryValue: b.totalInventoryValue,
      };
      return currentBalance;
    }),
  };

  const movementRepo = {
    create: jest.fn(async (m: any) => ({ id: 'mov-bb', ...m })),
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
    jest.clearAllMocks();
  });

  it('Valores límite de cantidad y costo en POST /api/v1/inventory/movements', async () => {
    // Cantidad = 0 (debajo del mínimo 0.0001) -> 400
    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({ sku: 'PROD-BB-01', direction: 'ENTRADA', operation_type_code: '02', quantity: 0, unit_cost: 10 })
      .expect(400);

    // Costo negativo -> 400
    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({ sku: 'PROD-BB-01', direction: 'ENTRADA', operation_type_code: '02', quantity: 1, unit_cost: -0.01 })
      .expect(400);

    // Límite inferior válido: quantity = 0.0001, unit_cost = 0 -> 201
    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({ sku: 'PROD-BB-01', direction: 'ENTRADA', operation_type_code: '02', quantity: 0.0001, unit_cost: 0 })
      .expect(201);
  });

  it('Tabla de decisiones en salida: stock insuficiente (400), SKU inexistente (404), vaciado total exacto (201)', async () => {
    // Entrada inicial 5 u.
    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({ sku: 'PROD-BB-01', direction: 'ENTRADA', operation_type_code: '02', quantity: 5, unit_cost: 50 })
      .expect(201);

    // Salida mayor a stock (5.0001 > 5) -> 400
    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({ sku: 'PROD-BB-01', direction: 'SALIDA', operation_type_code: '01', quantity: 5.0001 })
      .expect(400);

    // SKU inexistente -> 404
    await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({ sku: 'NO-EXISTE', direction: 'SALIDA', operation_type_code: '01', quantity: 1 })
      .expect(404);

    // Salida exacta igual al stock disponible (5 == 5) -> 201 con stock resultante 0
    const vaciado = await request(app.getHttpServer())
      .post('/api/v1/inventory/movements')
      .send({ sku: 'PROD-BB-01', direction: 'SALIDA', operation_type_code: '01', quantity: 5 })
      .expect(201);

    expect(vaciado.body.resultingStock).toBe(0);
    expect(vaciado.body.resultingTotalValue).toBe(0);
  });
});
