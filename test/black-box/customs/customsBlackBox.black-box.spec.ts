import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { applyGlobalValidation } from '../../../src/main';
import { AuthGuard } from '../../../src/modules/auth/infrastructure/guards/authGuard';
import { CustomsController } from '../../../src/modules/customs/infrastructure/controllers/customsController';
import { CustomsShipmentController } from '../../../src/modules/customs/infrastructure/controllers/customsShipmentController';
import { CalculateDuaUseCase } from '../../../src/modules/customs/application/use-cases/calculateDuaUseCase';
import { RegisterDuaUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaUseCase';
import { RegisterDuaWizardUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaWizardUseCase';
import { GetCustomsDeclarationByIdUseCase } from '../../../src/modules/customs/application/use-cases/getCustomsDeclarationByIdUseCase';
import { ListCustomsDeclarationsUseCase } from '../../../src/modules/customs/application/use-cases/listCustomsDeclarationsUseCase';
import { SimulateDamTaxesUseCase } from '../../../src/modules/customs/application/use-cases/simulateDamTaxesUseCase';
import { CreateShipmentUseCase } from '../../../src/modules/customs/application/use-cases/createShipmentUseCase';
import { ListShipmentsUseCase } from '../../../src/modules/customs/application/use-cases/listShipmentsUseCase';
import { GetShipmentByIdUseCase } from '../../../src/modules/customs/application/use-cases/getShipmentByIdUseCase';
import { AddShipmentDocumentUseCase } from '../../../src/modules/customs/application/use-cases/addShipmentDocumentUseCase';
import { AddShipmentEventUseCase } from '../../../src/modules/customs/application/use-cases/addShipmentEventUseCase';
import { CUSTOMS_REPOSITORY_PORT } from '../../../src/modules/customs/domain/ports/customsRepositoryPort';
import { CUSTOMS_SHIPMENT_REPOSITORY_PORT } from '../../../src/modules/customs/domain/ports/customsShipmentRepositoryPort';
import { CUSTOMS_SETTLEMENT_REPOSITORY_PORT } from '../../../src/modules/customs/domain/ports/customsSettlementRepositoryPort';

describe('Caja Negra — Módulo de Importaciones (Partición de Equivalencia y Valores Límite)', () => {
  let app: INestApplication;
  let companyHeader: string | undefined = 'comp-bb-1';

  const shipmentRepo = {
    createShipment: jest.fn(async (data: any) => ({ id: 'ship-bb-1', ...data })),
    findShipmentByNumber: jest.fn(async () => null),
    findShipmentById: jest.fn(async () => null),
    listShipments: jest.fn(async () => ({ data: [], total: 0, page: 1, limit: 10, totalPages: 0 })),
    addDocument: jest.fn(),
    addEvent: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CustomsController, CustomsShipmentController],
      providers: [
        CalculateDuaUseCase,
        RegisterDuaUseCase,
        RegisterDuaWizardUseCase,
        GetCustomsDeclarationByIdUseCase,
        ListCustomsDeclarationsUseCase,
        SimulateDamTaxesUseCase,
        CreateShipmentUseCase,
        ListShipmentsUseCase,
        GetShipmentByIdUseCase,
        AddShipmentDocumentUseCase,
        AddShipmentEventUseCase,
        { provide: CUSTOMS_REPOSITORY_PORT, useValue: { findDeclarationById: jest.fn(), findDeclarationByDuaNumber: jest.fn(), listDeclarations: jest.fn(), saveDeclaration: jest.fn() } },
        { provide: CUSTOMS_SHIPMENT_REPOSITORY_PORT, useValue: shipmentRepo },
        { provide: CUSTOMS_SETTLEMENT_REPOSITORY_PORT, useValue: { createSettlement: jest.fn(), createMany: jest.fn() } },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          const req = ctx.switchToHttp().getRequest();
          req.user = companyHeader ? { userId: 'u-1', companyId: companyHeader, role: 'ADMIN' } : {};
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
    companyHeader = 'comp-bb-1';
    jest.clearAllMocks();
  });

  describe('Valores Límite — Cálculo de Liquidación DAM (POST /api/v1/customs/calculate)', () => {
    it.each([
      ['FOB en 0 (inválido)', { fob_value_usd: 0, freight_value_usd: 100, insurance_value_usd: 10, exchange_rate: 3.75, ad_valorem_rate: 6, perception_rate: 3.5 }, 400],
      ['Flete negativo (inválido)', { fob_value_usd: 100, freight_value_usd: -0.01, insurance_value_usd: 10, exchange_rate: 3.75, ad_valorem_rate: 6, perception_rate: 3.5 }, 400],
      ['Tipo de cambio en 0 (inválido)', { fob_value_usd: 100, freight_value_usd: 0, insurance_value_usd: 0, exchange_rate: 0, ad_valorem_rate: 0, perception_rate: 3.5 }, 400],
      ['Límite mínimo válido (FOB=0.01, flete=0, seguro=0, adValorem=0)', { fob_value_usd: 0.01, freight_value_usd: 0, insurance_value_usd: 0, exchange_rate: 3.75, ad_valorem_rate: 0, perception_rate: 3.5 }, 200],
      ['Caso comercial estándar (FOB=10000, AdValorem=6%)', { fob_value_usd: 10000, freight_value_usd: 800, insurance_value_usd: 150, exchange_rate: 3.75, ad_valorem_rate: 6, perception_rate: 3.5 }, 200],
    ])('%s → HTTP %d', async (_label, payload, expectedStatus) => {
      await request(app.getHttpServer())
        .post('/api/v1/customs/calculate')
        .send(payload)
        .expect(expectedStatus);
    });
  });

  describe('Partición de Equivalencia — Expediente (POST /api/v1/customs/shipments)', () => {
    it('acepta formato válido EXP-YYYY-NNNN (201) y rechaza formato inválido o sin empresa (400/401)', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/customs/shipments')
        .send({ shipment_number: 'EXP-26-1' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/customs/shipments')
        .send({ shipment_number: 'EXP-2026-0001' })
        .expect(201);

      companyHeader = undefined;
      await request(app.getHttpServer())
        .post('/api/v1/customs/shipments')
        .send({ shipment_number: 'EXP-2026-0002' })
        .expect(401);
    });
  });
});
