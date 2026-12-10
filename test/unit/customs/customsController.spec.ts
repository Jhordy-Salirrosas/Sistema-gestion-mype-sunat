import { UnauthorizedException } from '@nestjs/common';
import { CustomsController } from '../../../src/modules/customs/infrastructure/controllers/customsController';
import { CalculateDuaUseCase } from '../../../src/modules/customs/application/use-cases/calculateDuaUseCase';
import { RegisterDuaUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaUseCase';
import { GetCustomsDeclarationByIdUseCase } from '../../../src/modules/customs/application/use-cases/getCustomsDeclarationByIdUseCase';
import { ListCustomsDeclarationsUseCase } from '../../../src/modules/customs/application/use-cases/listCustomsDeclarationsUseCase';
import { RegisterDuaWizardUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaWizardUseCase';
import { SimulateDamTaxesUseCase } from '../../../src/modules/customs/application/use-cases/simulateDamTaxesUseCase';
import { CalculateDuaDto } from '../../../src/modules/customs/application/dto/calculateDuaDto';
import { RegisterDuaDto } from '../../../src/modules/customs/application/dto/registerDuaDto';

describe('CustomsController', () => {
  let controller: CustomsController;
  let calculateDuaUseCase: jest.Mocked<CalculateDuaUseCase>;
  let registerDuaUseCase: jest.Mocked<RegisterDuaUseCase>;
  let getCustomsDeclarationByIdUseCase: jest.Mocked<GetCustomsDeclarationByIdUseCase>;
  let listCustomsDeclarationsUseCase: jest.Mocked<ListCustomsDeclarationsUseCase>;
  let registerDuaWizardUseCase: jest.Mocked<RegisterDuaWizardUseCase>;
  let simulateDamTaxesUseCase: jest.Mocked<SimulateDamTaxesUseCase>;

  beforeEach(() => {
    calculateDuaUseCase = { execute: jest.fn() } as any;
    registerDuaUseCase = { execute: jest.fn() } as any;
    getCustomsDeclarationByIdUseCase = { execute: jest.fn() } as any;
    listCustomsDeclarationsUseCase = { execute: jest.fn() } as any;
    registerDuaWizardUseCase = { execute: jest.fn() } as any;
    simulateDamTaxesUseCase = { execute: jest.fn() } as any;

    controller = new CustomsController(
      calculateDuaUseCase,
      registerDuaUseCase,
      getCustomsDeclarationByIdUseCase,
      listCustomsDeclarationsUseCase,
      registerDuaWizardUseCase,
      simulateDamTaxesUseCase,
    );
  });

  it('debe delegar el cálculo de liquidación DUA al caso de uso', () => {
    const mockResponse = {
      cif_value_usd: 12000,
      cif_value_pen: 45600,
      ad_valorem_amount_pen: 2736,
      igv_ipm_amount_pen: 8700.48,
      perception_amount_pen: 1996.18,
      total_customs_taxes_pen: 13432.66,
    };

    calculateDuaUseCase.execute.mockReturnValue(mockResponse);

    const dto: CalculateDuaDto = {
      fob_value_usd: 10000,
      freight_value_usd: 1500,
      insurance_value_usd: 500,
      exchange_rate: 3.8,
      ad_valorem_rate: 6.0,
      perception_rate: 3.5,
    };

    const result = controller.calculateLiquidation(dto);
    expect(result).toEqual(mockResponse);
    expect(calculateDuaUseCase.execute).toHaveBeenCalledWith(dto);
  });

  it('debe simular liquidación de tributos aduaneros DAM', async () => {
    const mockSim = { total_taxes: 5000 };
    simulateDamTaxesUseCase.execute.mockResolvedValue(mockSim as any);

    const res = await controller.simulateDeclaration({} as any);
    expect(res).toEqual(mockSim);
    expect(simulateDamTaxesUseCase.execute).toHaveBeenCalled();
  });

  it('debe registrar DUA a través del Wizard paso a paso', async () => {
    const mockWizardRes = { declarationId: 'decl-wizard-1' };
    registerDuaWizardUseCase.execute.mockResolvedValue(mockWizardRes as any);

    const res = await controller.registerDeclarationWizard('comp-001', {} as any);
    expect(res).toEqual(mockWizardRes);
    expect(registerDuaWizardUseCase.execute).toHaveBeenCalledWith({}, 'comp-001');
  });

  it('debe arrojar UnauthorizedException si falta companyId en wizard, list o get', async () => {
    await expect(controller.registerDeclarationWizard(undefined, {} as any)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.getDeclarationById('decl-1', undefined)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.listDeclarations(undefined)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('debe arrojar Error si no están inyectados los casos de uso opcionales en CustomsController', async () => {
    const bareController = new CustomsController(
      calculateDuaUseCase,
      registerDuaUseCase,
      getCustomsDeclarationByIdUseCase,
      listCustomsDeclarationsUseCase,
      undefined,
      undefined,
    );

    await expect(bareController.simulateDeclaration({} as any)).rejects.toThrow(
      'SimulateDamTaxesUseCase no está inyectado',
    );
    await expect(bareController.registerDeclarationWizard('comp-001', {} as any)).rejects.toThrow(
      'RegisterDuaWizardUseCase no está inyectado',
    );
  });

  it('debe registrar una DUA y delegar al caso de uso con el companyId verificado', async () => {
    const mockResponse = {
      id: 'dua-123',
      dua_number: '118-2026-10-001234',
      customs_agency_code: '118',
      regime_code: '10',
      numeration_date: new Date('2026-10-15'),
      cif_value_usd: 12000,
      cif_value_pen: 45600,
      total_customs_taxes_pen: 13432.66,
      status: 'LIQUIDADO',
      items_count: 1,
      created_at: new Date(),
    };

    registerDuaUseCase.execute.mockResolvedValue(mockResponse);

    const dto: RegisterDuaDto = {
      dua_number: '118-2026-10-001234',
      customs_agency_code: '118',
      regime_code: '10',
      numeration_date: '2026-10-15',
      fob_value_usd: 10000,
      freight_value_usd: 1500,
      insurance_value_usd: 500,
      exchange_rate: 3.8,
      ad_valorem_rate: 6.0,
      perception_rate: 3.5,
      items: [
        {
          item_order: 1,
          hs_code: '8471300000',
          commercial_description: 'Laptop',
          quantity: 10,
          unit_code: 'NIU',
          fob_unit_usd: 1000,
        },
      ],
    };

    const result = await controller.registerDeclaration('comp-001', dto);
    expect(result).toEqual(mockResponse);
    expect(registerDuaUseCase.execute).toHaveBeenCalledWith(dto, 'comp-001');
  });

  it('debe arrojar UnauthorizedException si no se provee companyId al registrar DUA', async () => {
    const dto: RegisterDuaDto = {
      dua_number: '118-2026-10-001234',
      customs_agency_code: '118',
      numeration_date: '2026-10-15',
      fob_value_usd: 10000,
      freight_value_usd: 1500,
      insurance_value_usd: 500,
      exchange_rate: 3.8,
      ad_valorem_rate: 6.0,
      perception_rate: 3.5,
      items: [],
    };

    await expect(controller.registerDeclaration(undefined, dto)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('debe obtener el detalle de una DAM por id', async () => {
    const mockDetail = {
      id: 'dua-123',
      dua_number: '118-2026-10-001234',
      customs_agency_code: '118',
      regime_code: '10',
      numeration_date: new Date('2026-10-15'),
      fob_value_usd: 10000,
      freight_value_usd: 1500,
      insurance_value_usd: 500,
      cif_value_usd: 12000,
      exchange_rate: 3.8,
      cif_value_pen: 45600,
      ad_valorem_rate: 6.0,
      ad_valorem_amount_pen: 2736,
      igv_rate: 16.0,
      ipm_rate: 2.0,
      igv_ipm_amount_pen: 8700.48,
      perception_rate: 3.5,
      perception_amount_pen: 1996.18,
      total_customs_taxes_pen: 13432.66,
      status: 'LIQUIDADO',
      items: [],
      created_at: new Date(),
    };

    getCustomsDeclarationByIdUseCase.execute.mockResolvedValue(mockDetail);

    const result = await controller.getDeclarationById('dua-123', 'comp-001');
    expect(result).toEqual(mockDetail);
    expect(getCustomsDeclarationByIdUseCase.execute).toHaveBeenCalledWith('dua-123', 'comp-001');
  });

  it('debe listar declaraciones por empresa', async () => {
    const mockList = [
      {
        id: 'dua-1',
        duaNumber: '118-2026-10-000001',
        customsAgencyCode: '118',
        numerationDate: new Date('2026-10-01'),
        cifValueUsd: 5000,
        cifValuePen: 19000,
        totalCustomsTaxesPen: 5500,
        status: 'LIQUIDADO',
        itemsCount: 2,
        createdAt: new Date(),
      },
    ];

    listCustomsDeclarationsUseCase.execute.mockResolvedValue(mockList);

    const result = await controller.listDeclarations('comp-001');
    expect(result).toEqual(mockList);
    expect(listCustomsDeclarationsUseCase.execute).toHaveBeenCalledWith('comp-001');
  });

  it('gestiona documentos de declaración y catálogos con y sin Prisma', async () => {
    expect(await controller.getCatalogsBrokers('agencia')).toEqual([]);
    expect(await controller.getCatalogsOffices()).toEqual([]);
    expect(await controller.getCatalogsBanks()).toEqual([]);
    expect(await controller.getCatalogsVuceEntities()).toEqual([]);
    await expect(controller.getDeclarationDocuments('d-1', undefined)).rejects.toThrow(UnauthorizedException);
    expect(await controller.getDeclarationDocuments('d-1', 'comp-001')).toEqual([]);
    await expect(controller.getCatalogsSuppliers(undefined, 'q')).rejects.toThrow(UnauthorizedException);
    expect(await controller.getCatalogsSuppliers('comp-001', 'q')).toEqual([]);
    await expect(controller.uploadDeclarationDocument('d-1', undefined, {} as any)).rejects.toThrow(UnauthorizedException);
    const bareDoc = await controller.uploadDeclarationDocument('d-1', 'comp-001', {
      format_type: 'A',
      file_name: 'dua.pdf',
      storage_url: 'https://cdn/dua.pdf',
    });
    expect(bareDoc.declaration_id).toBe('d-1');

    const mockPrisma = {
      customsDeclarationDocument: {
        create: jest.fn().mockResolvedValue({ id: 'doc-1' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'doc-1' }]),
      },
      customsBroker: { findMany: jest.fn().mockResolvedValue([{ id: 'br-1' }]) },
      foreignSupplier: { findMany: jest.fn().mockResolvedValue([{ id: 'sup-1' }]) },
      customsOffice: { findMany: jest.fn().mockResolvedValue([{ code: '118' }]) },
      authorizedBank: { findMany: jest.fn().mockResolvedValue([{ code: '002' }]) },
      vuceEntity: { findMany: jest.fn().mockResolvedValue([{ code: 'DIGESA' }]) },
    };
    const prismaCtrl = new CustomsController(
      calculateDuaUseCase,
      registerDuaUseCase,
      getCustomsDeclarationByIdUseCase,
      listCustomsDeclarationsUseCase,
      registerDuaWizardUseCase,
      simulateDamTaxesUseCase,
      mockPrisma as any,
    );

    expect(
      await prismaCtrl.uploadDeclarationDocument('d-1', 'comp-001', {
        format_type: 'A',
        file_name: 'dua.pdf',
        storage_url: 'https://cdn/dua.pdf',
      }),
    ).toEqual({ id: 'doc-1' });
    expect(await prismaCtrl.getDeclarationDocuments('d-1', 'comp-001')).toEqual([{ id: 'doc-1' }]);
    expect(await prismaCtrl.getCatalogsBrokers('agencia')).toEqual([{ id: 'br-1' }]);
    expect(await prismaCtrl.getCatalogsSuppliers('comp-001', 'china')).toEqual([{ id: 'sup-1' }]);
    expect(await prismaCtrl.getCatalogsOffices()).toEqual([{ code: '118' }]);
    expect(await prismaCtrl.getCatalogsBanks()).toEqual([{ code: '002' }]);
    expect(await prismaCtrl.getCatalogsVuceEntities()).toEqual([{ code: 'DIGESA' }]);
  });

  it('asigna canal y otorga levante con validación de companyId e inyección opcional', async () => {
    const assignUc = { execute: jest.fn().mockResolvedValue({ channel: 'NARANJA' }) };
    const releaseUc = { execute: jest.fn().mockResolvedValue({ status: 'CON_LEVANTE' }) };

    await expect(controller.assignDeclarationChannel('d-1', undefined, { channel: 'VERDE' } as any)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.assignDeclarationChannel('d-1', 'comp-001', { channel: 'VERDE' } as any)).rejects.toThrow(
      'AssignDeclarationChannelUseCase no está inyectado',
    );
    await expect(controller.grantDeclarationRelease('d-1', undefined, {} as any)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.grantDeclarationRelease('d-1', 'comp-001', {} as any)).rejects.toThrow(
      'GrantDeclarationReleaseUseCase no está inyectado',
    );

    const mockPrisma = {
      customsBroker: {
        count: jest.fn().mockResolvedValue(150),
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 140 }),
        findMany: jest.fn().mockResolvedValue([{ broker_code: '0014' }]),
      },
    };
    const fullCtrl = new CustomsController(
      calculateDuaUseCase,
      registerDuaUseCase,
      getCustomsDeclarationByIdUseCase,
      listCustomsDeclarationsUseCase,
      registerDuaWizardUseCase,
      simulateDamTaxesUseCase,
      mockPrisma as any,
      assignUc as any,
      releaseUc as any,
    );

    expect(await fullCtrl.assignDeclarationChannel('d-1', 'comp-001', { channel: 'NARANJA' } as any)).toEqual({
      channel: 'NARANJA',
    });
    expect(assignUc.execute).toHaveBeenCalledWith('d-1', { channel: 'NARANJA' }, 'comp-001');

    expect(
      await fullCtrl.grantDeclarationRelease('d-1', 'comp-001', { inspection_notes: 'Conforme' } as any),
    ).toEqual({ status: 'CON_LEVANTE' });
    expect(releaseUc.execute).toHaveBeenCalledWith('d-1', 'comp-001', 'Conforme');

    const brokers = await fullCtrl.getCatalogsBrokers('  ');
    expect(brokers).toEqual([{ broker_code: '0014' }]);
    expect(mockPrisma.customsBroker.upsert).toHaveBeenCalledTimes(10);
    expect(mockPrisma.customsBroker.deleteMany).toHaveBeenCalled();
  });
});
