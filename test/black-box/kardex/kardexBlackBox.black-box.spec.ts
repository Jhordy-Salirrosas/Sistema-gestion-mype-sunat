import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { applyGlobalValidation } from '../../../src/main';
import { AuthGuard } from '../../../src/modules/auth/infrastructure/guards/authGuard';
import { InventoryPleController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryPleController';
import { EvaluateBookObligationUseCase } from '../../../src/modules/inventory/application/use-cases/evaluateBookObligationUseCase';
import { GeneratePleBookUseCase } from '../../../src/modules/inventory/application/use-cases/generatePleBookUseCase';
import { Ple13_1FlatFileWriterAdapter } from '../../../src/modules/inventory/infrastructure/adapters/ple13_1FlatFileWriterAdapter';
import { Ple12_1FlatFileWriterAdapter } from '../../../src/modules/inventory/infrastructure/adapters/ple12_1FlatFileWriterAdapter';
import { PleStructureValidatorService } from '../../../src/modules/inventory/infrastructure/adapters/pleStructureValidatorService';
import { INVENTORY_OBLIGATION_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryObligationRepositoryPort';
import { INVENTORY_MOVEMENT_REPOSITORY_PORT } from '../../../src/modules/inventory/domain/ports/IInventoryMovementRepositoryPort';
import { PrismaService } from '../../../src/database/prismaService';

describe('Caja Negra — Módulo de Kardex y PLE (Tablas de Decisión SUNAT y Partición)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [InventoryPleController],
      providers: [
        EvaluateBookObligationUseCase,
        GeneratePleBookUseCase,
        PleStructureValidatorService,
        Ple13_1FlatFileWriterAdapter,
        Ple12_1FlatFileWriterAdapter,
        {
          provide: INVENTORY_OBLIGATION_REPOSITORY_PORT,
          useValue: {
            saveDecision: jest.fn(async (d: any) => ({ id: 'obl-bb', ...d })),
            findByFiscalYear: jest.fn(async () => null),
          },
        },
        {
          provide: INVENTORY_MOVEMENT_REPOSITORY_PORT,
          useValue: {
            findAllByCompany: jest.fn(async () => [
              {
                id: 'm1',
                sku: 'SKU-BB',
                productDescription: 'Producto Prueba',
                movementDate: new Date('2026-05-01T12:00:00Z'),
                documentTypeCode: '01',
                documentSerial: 'F001',
                documentNumber: '000010',
                operationTypeCode: '02',
                direction: 'ENTRADA',
                quantity: 5,
                unitCost: 20,
                totalCost: 100,
                resultingStock: 5,
                resultingUnitCost: 20,
                resultingTotalValue: 100,
              },
            ]),
          },
        },
        {
          provide: PrismaService,
          useValue: {
            company: { findUnique: jest.fn(async () => ({ ruc: '20601234567' })) },
          },
        },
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

  it('Tabla de decisiones Art. 35 LIR en POST /api/v1/inventory/ple/evaluate', async () => {
    // Valores inválidos -> 400
    await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/evaluate')
      .send({ fiscal_year: 2019, annual_revenue_uit: 100, tax_regime: 'GENERAL' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/evaluate')
      .send({ fiscal_year: 2026, annual_revenue_uit: -1, tax_regime: 'GENERAL' })
      .expect(400);

    // Tramo 1: <= 500 UIT -> Ambos EXCEPTUADO
    const low = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/evaluate')
      .send({ fiscal_year: 2026, annual_revenue_uit: 500, tax_regime: 'MYPE_TRIBUTARIO' })
      .expect(200);
    expect(low.body.ple12_1Status).toBe('EXCEPTUADO');
    expect(low.body.ple13_1Status).toBe('EXCEPTUADO');

    // Tramo 2: > 500 y <= 1500 UIT -> 12.1 OBLIGATORIO, 13.1 VOLUNTARIO
    const mid = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/evaluate')
      .send({ fiscal_year: 2026, annual_revenue_uit: 500.01, tax_regime: 'MYPE_TRIBUTARIO' })
      .expect(200);
    expect(mid.body.ple12_1Status).toBe('OBLIGATORIO');
    expect(mid.body.ple13_1Status).toBe('VOLUNTARIO');

    // Límite superior tramo 2: 1500 UIT exactos
    const boundary1500 = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/evaluate')
      .send({ fiscal_year: 2026, annual_revenue_uit: 1500, tax_regime: 'GENERAL' })
      .expect(200);
    expect(boundary1500.body.ple12_1Status).toBe('OBLIGATORIO');
    expect(boundary1500.body.ple13_1Status).toBe('VOLUNTARIO');

    // Tramo 3: > 1500 UIT -> 12.1 EXCEPTUADO (RS 239-2008), 13.1 OBLIGATORIO
    const high = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/evaluate')
      .send({ fiscal_year: 2026, annual_revenue_uit: 1500.01, tax_regime: 'GENERAL' })
      .expect(200);
    expect(high.body.ple12_1Status).toBe('EXCEPTUADO');
    expect(high.body.ple13_1Status).toBe('OBLIGATORIO');

    // Régimen RER -> Ambos EXCEPTUADO sin importar UIT
    const rer = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/evaluate')
      .send({ fiscal_year: 2026, annual_revenue_uit: 2000, tax_regime: 'RER' })
      .expect(200);
    expect(rer.body.ple12_1Status).toBe('EXCEPTUADO');
    expect(rer.body.ple13_1Status).toBe('EXCEPTUADO');
  });

  it('Partición de equivalencia en POST /api/v1/inventory/ple/export (12.1, 13.1 e inválido)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/export')
      .send({ fiscal_year: 2026, book_type: '14.1' })
      .expect(400);

    const p12 = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/export')
      .send({ fiscal_year: 2026, book_type: '12.1' })
      .expect(200);
    expect(p12.text).toContain('SKU-BB');

    const p13 = await request(app.getHttpServer())
      .post('/api/v1/inventory/ple/export')
      .send({ fiscal_year: 2026, book_type: '13.1' })
      .expect(200);
    expect(p13.text).toContain('SKU-BB');
  });
});
