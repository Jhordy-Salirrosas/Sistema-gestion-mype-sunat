import { ConflictException, UnauthorizedException } from '@nestjs/common';
import {
  InventoryCatalogsService,
  SUNAT_OFFICIAL_UNITS,
} from '../../../src/modules/inventory/application/services/inventoryCatalogsService';
import { InventoryCatalogsController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryCatalogsController';

describe('CP-INV-02 | Administrar Catálogos Auxiliares y Almacenes', () => {
  const companyId = 'comp-test-100';
  let mockPrisma: any;
  let service: InventoryCatalogsService;
  let controller: InventoryCatalogsController;

  beforeEach(() => {
    mockPrisma = {
      sunatUnitMeasurement: { findMany: jest.fn().mockResolvedValue(SUNAT_OFFICIAL_UNITS), upsert: jest.fn() },
      inventoryBrand: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn().mockResolvedValue({ id: 'b1' }), update: jest.fn() },
      inventoryCategory: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      inventoryModel: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      inventoryManufacturer: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      inventoryTag: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
      user: { findMany: jest.fn() },
      businessPartner: { findMany: jest.fn() },
    };
    service = new InventoryCatalogsService(mockPrisma);
    controller = new InventoryCatalogsController(service);
  });

  it('CP-INV-02-01 | Escenario principal: lista tablas oficiales SUNAT (T.5 y T.6) y crea/edita marca en catálogo', async () => {
    const units = await controller.listUnits();
    const types = await controller.listExistenceTypes();
    expect(units.some((u) => u.code === 'NIU')).toBe(true);
    expect(types.some((t) => t.code === '01')).toBe(true);

    mockPrisma.inventoryBrand.findFirst.mockResolvedValue(null);
    mockPrisma.inventoryBrand.create.mockResolvedValue({ id: 'b-1', name: 'Anypsa', code: 'ANY' });
    const created = await service.createBrand(companyId, { name: 'Anypsa', code: 'ANY' });
    expect(created.name).toBe('Anypsa');
  });

  it('CP-INV-02-02 | Escenario de error: previene marca duplicada (409) y exige companyId autenticado (401)', async () => {
    mockPrisma.inventoryBrand.findFirst.mockResolvedValue({ id: 'b-1', name: 'Anypsa' });
    await expect(service.createBrand(companyId, { name: 'Anypsa', code: 'ANY' })).rejects.toThrow(ConflictException);

    await expect(controller.listBrands(undefined)).rejects.toThrow(UnauthorizedException);
  });
});
