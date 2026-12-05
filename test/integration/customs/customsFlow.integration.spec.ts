import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { applyGlobalValidation } from '../../../src/main';
import { AuthGuard } from '../../../src/modules/auth/infrastructure/guards/authGuard';
import { CustomsController } from '../../../src/modules/customs/infrastructure/controllers/customsController';
import { LandedCostController } from '../../../src/modules/customs/infrastructure/controllers/landedCostController';
import { CalculateDuaUseCase } from '../../../src/modules/customs/application/use-cases/calculateDuaUseCase';
import { RegisterDuaUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaUseCase';
import { RegisterDuaWizardUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaWizardUseCase';
import { GetCustomsDeclarationByIdUseCase } from '../../../src/modules/customs/application/use-cases/getCustomsDeclarationByIdUseCase';
import { ListCustomsDeclarationsUseCase } from '../../../src/modules/customs/application/use-cases/listCustomsDeclarationsUseCase';
import { SimulateDamTaxesUseCase } from '../../../src/modules/customs/application/use-cases/simulateDamTaxesUseCase';
import { AddLocalExpenseUseCase } from '../../../src/modules/customs/application/use-cases/addLocalExpenseUseCase';
import { CalculateLandedCostUseCase } from '../../../src/modules/customs/application/use-cases/calculateLandedCostUseCase';
import { ApproveLandedCostSheetUseCase } from '../../../src/modules/customs/application/use-cases/approveLandedCostSheetUseCase';
import { AdjustLateImportCostUseCase } from '../../../src/modules/customs/application/use-cases/adjustLateImportCostUseCase';
import { CUSTOMS_REPOSITORY_PORT } from '../../../src/modules/customs/domain/ports/customsRepositoryPort';
import { CUSTOMS_SHIPMENT_REPOSITORY_PORT } from '../../../src/modules/customs/domain/ports/customsShipmentRepositoryPort';
import { CUSTOMS_SETTLEMENT_REPOSITORY_PORT } from '../../../src/modules/customs/domain/ports/customsSettlementRepositoryPort';
import { LANDED_COST_REPOSITORY_PORT } from '../../../src/modules/customs/domain/ports/landedCostRepositoryPort';
import { CUSTOMS_EVENT_PUBLISHER_PORT } from '../../../src/modules/customs/domain/ports/customsEventPublisherPort';
import { NestCustomsEventPublisherAdapter } from '../../../src/modules/customs/infrastructure/adapters/nestCustomsEventPublisherAdapter';

describe('Customs (Importaciones) — Integración HTTP + Casos de Uso + Reglas NIC 2', () => {
  let app: INestApplication;
  let eventPublisher: NestCustomsEventPublisherAdapter;

  const mockShipment = {
    id: 'ship-int-1',
    company_id: 'comp-1',
    shipment_number: 'EXP-2026-0001',
    declarations: [
      {
        id: 'decl-int-1',
        dua_number: '118-2026-10-000123',
        items: [
          {
            id: 'item-1',
            item_order: 1,
            product_code: 'LAP-01',
            hs_code: '8471300000',
            commercial_description: 'Laptop Corporativa',
            quantity: 10,
            net_weight_kg: 20,
            fob_total_usd: 10000,
            allocated_cif_pen: 40000,
            allocated_duties_pen: 2400,
            destination_type: 'MERCADERIA',
          },
        ],
      },
    ],
  };

  let savedSheet: any = null;

  const landedCostRepo = {
    saveLocalExpense: jest.fn(async (data: any) => ({ id: 'exp-1', ...data })),
    findLocalExpensesByShipmentId: jest.fn(async () => [
      {
        id: 'exp-1',
        expense_concept: 'AGENCIAMIENTO',
        supplier_ruc: '20100070970',
        invoice_serial_number: 'F001-0001',
        net_amount_pen: 1000,
        proration_method: 'VALOR_FOB',
        is_capitalizable: true,
      },
    ]),
    saveLandedCostSheet: jest.fn(async (input: any) => {
      savedSheet = {
        id: 'sheet-int-1',
        company_id: 'comp-1',
        shipment_id: input.shipmentId,
        total_cif_pen: input.totalCifPen,
        total_duties_pen: input.totalDutiesPen,
        total_local_expenses_pen: input.totalLocalExpensesPen,
        total_inventory_cost_pen: input.totalInventoryCostPen,
        status: input.status,
        approved_by_accountant: input.approvedByAccountant,
        version: 1,
        shipment: {
          ...mockShipment,
          declarations: [
            {
              ...mockShipment.declarations[0],
              items: mockShipment.declarations[0].items.map((it) => ({
                ...it,
                allocated_local_cost_pen: 1000,
                final_landed_cost_unit_pen: 4340,
              })),
            },
          ],
        },
      };
      return savedSheet;
    }),
    findLandedCostSheetByShipmentId: jest.fn(async () => savedSheet),
  };

  const shipmentRepo = {
    findShipmentById: jest.fn(async () => mockShipment),
    addEvent: jest.fn(async () => ({ id: 'ev-1' })),
  };

  const customsRepo = {
    findDeclarationById: jest.fn(async () => null),
    findDeclarationByDuaNumber: jest.fn(async () => null),
    listDeclarations: jest.fn(async () => []),
    saveDeclaration: jest.fn(async (d: any) => ({ id: 'decl-new', ...d })),
  };

  beforeAll(async () => {
    eventPublisher = new NestCustomsEventPublisherAdapter();

    const moduleRef = await Test.createTestingModule({
      controllers: [CustomsController, LandedCostController],
      providers: [
        CalculateDuaUseCase,
        RegisterDuaUseCase,
        RegisterDuaWizardUseCase,
        GetCustomsDeclarationByIdUseCase,
        ListCustomsDeclarationsUseCase,
        SimulateDamTaxesUseCase,
        AddLocalExpenseUseCase,
        CalculateLandedCostUseCase,
        ApproveLandedCostSheetUseCase,
        AdjustLateImportCostUseCase,
        { provide: CUSTOMS_REPOSITORY_PORT, useValue: customsRepo },
        { provide: CUSTOMS_SHIPMENT_REPOSITORY_PORT, useValue: shipmentRepo },
        { provide: CUSTOMS_SETTLEMENT_REPOSITORY_PORT, useValue: { createSettlement: jest.fn(), createMany: jest.fn() } },
        { provide: LANDED_COST_REPOSITORY_PORT, useValue: landedCostRepo },
        { provide: CUSTOMS_EVENT_PUBLISHER_PORT, useValue: eventPublisher },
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
    savedSheet = null;
    jest.clearAllMocks();
  });

  it('POST /api/v1/customs/calculate integra DTO + CalculateDuaUseCase + cálculo real de tributos', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/customs/calculate')
      .send({
        fob_value_usd: 10000,
        freight_value_usd: 800,
        insurance_value_usd: 150,
        exchange_rate: 3.75,
        ad_valorem_rate: 6,
        perception_rate: 3.5,
      })
      .expect(200);

    expect(res.body.cif_value_usd).toBe(10950);
    expect(res.body.total_customs_taxes_pen).toBeGreaterThan(0);
  });

  it('POST /api/v1/customs/declarations/wizard rechaza payload incompatible con forbidNonWhitelisted (400)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/customs/declarations/wizard')
      .send({
        customs_code: '118',
        declaration_year: 2026,
        fob_total_usd: 5000,
      })
      .expect(400);

    expect(Array.isArray(res.body.message)).toBe(true);
    expect(res.body.message.some((e: any) => e.rule === 'whitelistValidation')).toBe(true);
  });

  it('POST /api/v1/customs/landed-cost/calculate y /approve integran ProrationEngine y emiten ImportCostApprovedEvent', async () => {
    const emitted: any[] = [];
    eventPublisher.once('customs.import_cost.approved', (ev) => emitted.push(ev));

    const calcRes = await request(app.getHttpServer())
      .post('/api/v1/customs/landed-cost/calculate')
      .send({ shipment_id: 'ship-int-1', approved_by_accountant: false })
      .expect(200);

    expect(calcRes.body.total_inventory_cost_pen).toBe(43400);
    expect(calcRes.body.series_breakdown).toHaveLength(1);
    expect(calcRes.body.series_breakdown[0].final_landed_cost_unit_pen).toBe(4340);

    const appRes = await request(app.getHttpServer())
      .post('/api/v1/customs/landed-cost/approve')
      .send({ shipmentId: 'ship-int-1' })
      .expect(200);

    expect(appRes.body.commercialItemsCount).toBe(1);
    expect(emitted).toHaveLength(1);
    expect(emitted[0].payload.totalInventoryCostPen).toBe(43400);
  });
});
