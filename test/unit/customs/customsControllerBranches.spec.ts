import { UnauthorizedException } from '@nestjs/common';
import { CustomsController } from '../../../src/modules/customs/infrastructure/controllers/customsController';

describe('CustomsController (ramas completas)', () => {
  const createDeps = () => ({
    calculateDuaUseCase: { execute: jest.fn().mockReturnValue({ cifUsd: 100 }) },
    registerDuaUseCase: { execute: jest.fn().mockResolvedValue({ id: 'd1' }) },
    getCustomsDeclarationByIdUseCase: { execute: jest.fn().mockResolvedValue({ id: 'd1' }) },
    listCustomsDeclarationsUseCase: { execute: jest.fn().mockResolvedValue([]) },
    registerDuaWizardUseCase: { execute: jest.fn().mockResolvedValue({ id: 'd1' }) },
    simulateDamTaxesUseCase: { execute: jest.fn().mockResolvedValue({ total: 100 }) },
    assignDeclarationChannelUseCase: { execute: jest.fn().mockResolvedValue({ channel: 'VERDE' }) },
    grantDeclarationReleaseUseCase: { execute: jest.fn().mockResolvedValue({ status: 'LEVANTE' }) },
    prisma: {
      customsDeclarationDocument: {
        create: jest.fn().mockResolvedValue({ id: 'doc1' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      customsOffice: { findMany: jest.fn().mockResolvedValue([]) },
      authorizedBank: { findMany: jest.fn().mockResolvedValue([]) },
      vuceEntity: { findMany: jest.fn().mockResolvedValue([]) },
      customsBroker: {
        count: jest.fn().mockResolvedValue(150),
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      },
      foreignSupplier: { findMany: jest.fn().mockResolvedValue([]) },
    },
  });

  it('cubre endpoints con dependencias completas (validando companyId y delegación)', async () => {
    const deps = createDeps();
    const ctrl = new CustomsController(
      deps.calculateDuaUseCase as never,
      deps.registerDuaUseCase as never,
      deps.getCustomsDeclarationByIdUseCase as never,
      deps.listCustomsDeclarationsUseCase as never,
      deps.registerDuaWizardUseCase as never,
      deps.simulateDamTaxesUseCase as never,
      deps.prisma as never,
      deps.assignDeclarationChannelUseCase as never,
      deps.grantDeclarationReleaseUseCase as never,
    );

    expect(ctrl.calculateLiquidation({} as never)).toEqual({ cifUsd: 100 });
    await ctrl.simulateDeclaration({} as never);

    await expect(ctrl.registerDeclarationWizard(undefined, {} as never)).rejects.toThrow(UnauthorizedException);
    await ctrl.registerDeclarationWizard('c1', {} as never);

    await expect(ctrl.registerDeclaration(undefined, {} as never)).rejects.toThrow(UnauthorizedException);
    await ctrl.registerDeclaration('c1', {} as never);

    await expect(ctrl.getDeclarationById('d1', undefined)).rejects.toThrow(UnauthorizedException);
    await ctrl.getDeclarationById('d1', 'c1');

    await expect(ctrl.assignDeclarationChannel('d1', undefined, {} as never)).rejects.toThrow(UnauthorizedException);
    await ctrl.assignDeclarationChannel('d1', 'c1', {} as never);

    await expect(ctrl.grantDeclarationRelease('d1', undefined, {} as never)).rejects.toThrow(UnauthorizedException);
    await ctrl.grantDeclarationRelease('d1', 'c1', { inspection_notes: 'ok' } as never);

    await expect(ctrl.listDeclarations(undefined)).rejects.toThrow(UnauthorizedException);
    await ctrl.listDeclarations('c1');

    await expect(ctrl.uploadDeclarationDocument('d1', undefined, {} as never)).rejects.toThrow(UnauthorizedException);
    await ctrl.uploadDeclarationDocument('d1', 'c1', {
      format_type: 'A',
      file_name: 'a.pdf',
      storage_url: 'https://cdn/a.pdf',
    } as never);

    await expect(ctrl.getDeclarationDocuments('d1', undefined)).rejects.toThrow(UnauthorizedException);
    await ctrl.getDeclarationDocuments('d1', 'c1');

    await ctrl.getCatalogsOffices();
    await ctrl.getCatalogsBanks();
    await ctrl.getCatalogsVuceEntities();
    await ctrl.getCatalogsBrokers('DHL');
    await ctrl.getCatalogsBrokers();

    await expect(ctrl.getCatalogsSuppliers(undefined)).rejects.toThrow(UnauthorizedException);
    await ctrl.getCatalogsSuppliers('c1', 'Acme');
    await ctrl.getCatalogsSuppliers('c1');
  });

  it('cubre ramas cuando las dependencias @Optional no están inyectadas', async () => {
    const deps = createDeps();
    const ctrl = new CustomsController(
      deps.calculateDuaUseCase as never,
      deps.registerDuaUseCase as never,
      deps.getCustomsDeclarationByIdUseCase as never,
      deps.listCustomsDeclarationsUseCase as never,
    );

    await expect(ctrl.simulateDeclaration({} as never)).rejects.toThrow('SimulateDamTaxesUseCase no está inyectado');
    await expect(ctrl.registerDeclarationWizard('c1', {} as never)).rejects.toThrow('RegisterDuaWizardUseCase no está inyectado');
    await expect(ctrl.assignDeclarationChannel('d1', 'c1', {} as never)).rejects.toThrow('AssignDeclarationChannelUseCase no está inyectado');
    await expect(ctrl.grantDeclarationRelease('d1', 'c1', {} as never)).rejects.toThrow('GrantDeclarationReleaseUseCase no está inyectado');

    const docRes = await ctrl.uploadDeclarationDocument('d1', 'c1', { format_type: 'A', file_name: 'a.pdf', storage_url: 'u' } as never);
    expect(docRes.declaration_id).toBe('d1');
    expect(await ctrl.getDeclarationDocuments('d1', 'c1')).toEqual([]);
    expect(await ctrl.getCatalogsOffices()).toEqual([]);
    expect(await ctrl.getCatalogsBanks()).toEqual([]);
    expect(await ctrl.getCatalogsVuceEntities()).toEqual([]);
    expect(await ctrl.getCatalogsBrokers()).toEqual([]);
    expect(await ctrl.getCatalogsSuppliers('c1')).toEqual([]);
  });
});
