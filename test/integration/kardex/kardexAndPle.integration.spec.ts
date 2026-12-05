import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { applyGlobalValidation } from '../../../src/main';
import { AuthGuard } from '../../../src/modules/auth/infrastructure/guards/authGuard';
import { InventoryKardexController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryKardexController';
import { InventoryPleController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryPleController';
import { InventoryKardexService } from '../../../src/modules/inventory/application/services/inventoryKardexService';
import { InventoryCostLayerService } from '../../../src/modules/inventory/application/services/inventoryCostLayerService';
import { EvaluateBookObligationUseCase } from '../../../src/modules/inventory/application/use-cases/evaluateBookObligationUseCase';
import { GeneratePleBookUseCase } from '../../../src/modules/inventory/application/use-cases/generatePleBookUseCase';
import { Ple13_1FlatFileWriterAdapter } from '../../../src/modules/inventory/infrastructure/adapters/ple13_1FlatFileWriterAdapter';
import { Ple12_1FlatFileWriterAdapter } from '../../../src/modules/inventory/infrastructure/adapters/ple12_1FlatFileWriterAdapter';
import { PleStructureValidatorService } from '../../../src/modules/inventory/infrastructure/adapters/pleStructureValidatorService';
import { INVENTORY_OBLIGATION_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryObligationRepositoryPort';
import { INVENTORY_MOVEMENT_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryMovementRepositoryPort';
import { PrismaService } from '../../../src/database/prismaService';

describe('Kardex y PLE — Integración HTTP + Servicio Kardex + Adaptadores SUNAT', () => {
  let app: INestApplication;

  const sampleMovementRow = {
    id: 'mov-k1',
    company_id: 'comp-1',
    warehouse_id: 'wh-1',
    product_id: 'prod-1',
    movement_number: 'IMP-0001',
    movement_date: new Date('2026-06-15T10:00:00Z'),
    operation_type_code: '18',
    document_type_code: '50',
    document_serial: '118',
    document_number: '2026-10-000123',
    direction: 'ENTRADA',
    quantity: 10,
    unit_cost: 250,
    total_cost: 2500,
    previous_stock: 0,
    resulting_stock: 10,
    resulting_unit_cost: 250,
    resulting_total_value: 2500,
    source_module: 'CUSTOMS',
    product: { sku: 'LAP-01', description: 'Laptop', sunat_unit_code: 'NIU' },
    warehouse: { warehouse_code: 'ALM-01' },
  };

  const prismaMock = {
    company: {
      findUnique: jest.fn(async () => ({
        id: 'comp-1',
        ruc: '20601234567',
        legal_name: 'Empresa Demo SAC',
        inventory_cost_method: 'PROMEDIO',
        updated_at: new Date(),
      })),
    },
    inventoryProduct: {
      findFirst: jest.fn(async () => ({ id: 'prod-1', sku: 'LAP-01' })),
      count: jest.fn(async () => 1),
    },
    inventoryWarehouse: {
      findFirst: jest.fn(async () => ({ id: 'wh-1', warehouse_code: 'ALM-01' })),
      findMany: jest.fn(async () => [{ id: 'wh-1', warehouse_code: 'ALM-01' }]),
      count: jest.fn(async () => 1),
    },
    inventoryBalance: {
      findMany: jest.fn(async () => [{ total_inventory_value: 2500 }]),
    },
    inventoryMovement: {
      findMany: jest.fn(async ({ where }: any) => {
        if (where?.operation_type_code === '16') return [];
        return [sampleMovementRow];
      }),
      count: jest.fn(async () => 1),
    },
  };

  const obligationRepo = {
    saveDecision: jest.fn(async (d: any) => ({ id: 'obl-1', ...d })),
    upsertDecision: jest.fn(async (d: any) => ({ id: 'obl-1', ...d })),
    findByFiscalYear: jest.fn(async (_c: string, year: number) => ({
      id: 'obl-1',
      fiscalYear: year,
      ple12_1Status: 'OBLIGATORIO',
      ple13_1Status: 'OBLIGATORIO',
    })),
  };

  const movementRepo = {
    findAllByCompany: jest.fn(async () => [
      {
        id: 'mov-k1',
        sku: 'LAP-01',
        productDescription: 'Laptop',
        movementDate: new Date('2026-06-15T10:00:00Z'),
        documentTypeCode: '50',
        documentSerial: '118',
        documentNumber: '000123',
        operationTypeCode: '18',
        direction: 'ENTRADA',
        quantity: 10,
        unitCost: 250,
        totalCost: 2500,
        resultingStock: 10,
        resultingUnitCost: 250,
        resultingTotalValue: 2500,
      },
    ]),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [InventoryKardexController, InventoryPleController],
      providers: [
        InventoryKardexService,
        InventoryCostLayerService,
        EvaluateBookObligationUseCase,
        GeneratePleBookUseCase,
        PleStructureValidatorService,
        Ple13_1FlatFileWriterAdapter,
        Ple12_1FlatFileWriterAdapter,
        { provide: PrismaService, useValue: prismaMock },
        { provide: INVENTORY_OBLIGATION_REPOSITORY_PORT, useValue: obligationRepo },
        { provide: INVENTORY_MOVEMENT_REPOSITORY_PORT, useValue: movementRepo },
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

  it('GET /api/v1/inventory/kardex y /kardex/config integran cálculo de totales y métricas', async () => {
    const kardex = await request(app.getHttpServer())
      .get('/api/v1/inventory/kardex')
      .expect(200);

    expect(kardex.body.mode).toBe('CONSOLIDATED');
    expect(kardex.body.totals.entriesQuantity).toBe(10);
    expect(kardex.body.final.totalValue).toBe(2500);

    const cfg = await request(app.getHttpServer())
      .get('/api/v1/inventory/kardex/config')
      .expect(200);

    expect(cfg.body.currentMethod).toBe('PROMEDIO');
    expect(cfg.body.totalInventoryValuePen).toBe(2500);
  });

  it('POST /api/v1/inventory/ple/evaluate y /ple/export generan libro PLE 13.1 SUNAT válido', async () => {
    const evalRes = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/evaluate')
      .send({ fiscal_year: 2026, annual_revenue_uit: 1600, tax_regime: 'GENERAL' })
      .expect(200);

    expect(evalRes.body.ple13_1Status).toBe('OBLIGATORIO');

    const expRes = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/export')
      .send({ fiscal_year: 2026, book_type: '13.1' })
      .expect(200);

    expect(expRes.headers['content-disposition']).toContain('LE2060123456720260000130100001111.txt');
    expect(expRes.text).toContain('LAP-01');
  });
});
