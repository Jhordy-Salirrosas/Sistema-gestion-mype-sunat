import { ConflictException, NotFoundException } from '@nestjs/common';
import { InventoryCatalogsService } from '../../../src/modules/inventory/application/services/inventoryCatalogsService';

function createPrismaMock() {
  return {
    sunatUnitMeasurement: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: 'NIU' }),
    },
    inventoryBrand: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'b1' }),
      update: jest.fn().mockResolvedValue({ id: 'b1' }),
    },
    inventoryModel: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'm1' }),
      update: jest.fn().mockResolvedValue({ id: 'm1' }),
    },
    inventoryCategory: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'c1' }),
      update: jest.fn().mockResolvedValue({ id: 'c1' }),
    },
    inventoryManufacturer: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'mf1' }),
      update: jest.fn().mockResolvedValue({ id: 'mf1' }),
    },
    inventoryTag: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 't1' }),
      update: jest.fn().mockResolvedValue({ id: 't1' }),
      delete: jest.fn().mockResolvedValue({ id: 't1' }),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([{ id: 'u1', full_name: 'Ana', role: 'ADMIN', email: 'a@e.com' }]),
    },
    businessPartner: {
      findMany: jest.fn().mockResolvedValue([{ id: 'bp1', legal_name: 'Trans SAC', doc_number: '20100070970' }]),
    },
  };
}

describe('InventoryCatalogsService (ramas completas)', () => {
  it('cubre unidades SUNAT, tipos de existencia y responsables autorizados', async () => {
    const prisma = createPrismaMock();
    const svc = new InventoryCatalogsService(prisma as never);

    // Sembrado cuando falta GLI y luego cuando ya existe
    prisma.sunatUnitMeasurement.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ code: 'GLI' }]);
    prisma.sunatUnitMeasurement.upsert.mockRejectedValueOnce(new Error('ignore'));
    await svc.listSunatUnits();

    prisma.sunatUnitMeasurement.findMany.mockResolvedValueOnce([{ code: 'GLI' }]);
    const units = await svc.listSunatUnits();
    expect(units).toEqual([{ code: 'GLI' }]);

    expect((await svc.listSunatExistenceTypes()).length).toBeGreaterThan(0);

    const resp = await svc.listAuthorizedResponsibles('c1');
    expect(resp.users).toHaveLength(1);
    expect(resp.transporters).toHaveLength(1);

    const svcMin = new InventoryCatalogsService({} as never);
    const respEmpty = await svcMin.listAuthorizedResponsibles('c1');
    expect(respEmpty).toEqual({ users: [], transporters: [] });
  });

  it('cubre marcas: list, create, update y delete con conflictos y not found', async () => {
    const prisma = createPrismaMock();
    const svc = new InventoryCatalogsService(prisma as never);

    prisma.inventoryBrand.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'b1' }]);
    prisma.inventoryBrand.create.mockRejectedValueOnce(new Error('dup'));
    await svc.listBrands('c1');
    prisma.inventoryBrand.findMany.mockResolvedValueOnce([{ id: 'b1' }]);
    await svc.listBrands('c1');

    prisma.inventoryBrand.findFirst.mockResolvedValueOnce({ id: 'b1' });
    await expect(svc.createBrand('c1', { name: 'Bosch' })).rejects.toThrow(ConflictException);
    prisma.inventoryBrand.findFirst.mockResolvedValueOnce(null);
    await svc.createBrand('c1', { name: 'Makita', code: 'mak', description: 'Herramientas' });

    prisma.inventoryBrand.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateBrand('c1', 'b1', {})).rejects.toThrow(NotFoundException);

    prisma.inventoryBrand.findFirst.mockResolvedValueOnce({ id: 'b1' }).mockResolvedValueOnce({ id: 'b2' });
    await expect(svc.updateBrand('c1', 'b1', { name: 'Dup' })).rejects.toThrow(ConflictException);

    prisma.inventoryBrand.findFirst.mockResolvedValueOnce({ id: 'b1' }).mockResolvedValueOnce(null);
    await svc.updateBrand('c1', 'b1', { name: 'New', code: 'new', description: '', is_active: false });

    prisma.inventoryBrand.findFirst.mockResolvedValueOnce(null);
    await expect(svc.deleteBrand('c1', 'b1')).rejects.toThrow(NotFoundException);
    prisma.inventoryBrand.findFirst.mockResolvedValueOnce({ id: 'b1' });
    await svc.deleteBrand('c1', 'b1');
  });

  it('cubre modelos y categorías: list, create, update y delete', async () => {
    const prisma = createPrismaMock();
    const svc = new InventoryCatalogsService(prisma as never);

    // Modelos
    prisma.inventoryModel.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'm1' }]);
    prisma.inventoryModel.create.mockRejectedValueOnce(new Error('dup'));
    await svc.listModels('c1');
    prisma.inventoryModel.findMany.mockResolvedValueOnce([{ id: 'm1' }]);
    await svc.listModels('c1');

    prisma.inventoryModel.findFirst.mockResolvedValueOnce({ id: 'm1' });
    await expect(svc.createModel('c1', { name: 'M1' })).rejects.toThrow(ConflictException);
    prisma.inventoryModel.findFirst.mockResolvedValueOnce(null);
    await svc.createModel('c1', { name: 'M1', code: 'm1', brand_name: 'Bosch', description: 'Desc' });

    prisma.inventoryModel.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateModel('c1', 'm1', {})).rejects.toThrow(NotFoundException);
    prisma.inventoryModel.findFirst.mockResolvedValueOnce({ id: 'm1' }).mockResolvedValueOnce({ id: 'm2' });
    await expect(svc.updateModel('c1', 'm1', { code: 'M2' })).rejects.toThrow(ConflictException);
    prisma.inventoryModel.findFirst.mockResolvedValueOnce({ id: 'm1' }).mockResolvedValueOnce(null);
    await svc.updateModel('c1', 'm1', { name: 'M1-B', code: 'M1B', brand_name: '', description: '', is_active: true });

    prisma.inventoryModel.findFirst.mockResolvedValueOnce(null);
    await expect(svc.deleteModel('c1', 'm1')).rejects.toThrow(NotFoundException);
    prisma.inventoryModel.findFirst.mockResolvedValueOnce({ id: 'm1' });
    await svc.deleteModel('c1', 'm1');

    // Categorías
    prisma.inventoryCategory.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'c1' }]);
    prisma.inventoryCategory.create.mockRejectedValueOnce(new Error('dup'));
    await svc.listCategories('c1');
    prisma.inventoryCategory.findMany.mockResolvedValueOnce([{ id: 'c1' }]);
    await svc.listCategories('c1');

    prisma.inventoryCategory.findFirst.mockResolvedValueOnce({ id: 'c1' });
    await expect(svc.createCategory('c1', { name: 'Cat1' })).rejects.toThrow(ConflictException);
    prisma.inventoryCategory.findFirst.mockResolvedValueOnce(null);
    await svc.createCategory('c1', { name: 'Cat1', code: 'cat1', sunat_code: '3011', description: 'D' });

    prisma.inventoryCategory.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateCategory('c1', 'c1', {})).rejects.toThrow(NotFoundException);
    prisma.inventoryCategory.findFirst.mockResolvedValueOnce({ id: 'c1' }).mockResolvedValueOnce({ id: 'c2' });
    await expect(svc.updateCategory('c1', 'c1', { code: 'CAT2' })).rejects.toThrow(ConflictException);
    prisma.inventoryCategory.findFirst.mockResolvedValueOnce({ id: 'c1' }).mockResolvedValueOnce(null);
    await svc.updateCategory('c1', 'c1', { name: 'Cat2', code: 'CAT2', sunat_code: '', description: '', is_active: false });

    prisma.inventoryCategory.findFirst.mockResolvedValueOnce(null);
    await expect(svc.deleteCategory('c1', 'c1')).rejects.toThrow(NotFoundException);
    prisma.inventoryCategory.findFirst.mockResolvedValueOnce({ id: 'c1' });
    await svc.deleteCategory('c1', 'c1');
  });

  it('cubre fabricantes y etiquetas: list, create, update y delete', async () => {
    const prisma = createPrismaMock();
    const svc = new InventoryCatalogsService(prisma as never);

    // Fabricantes
    await svc.listManufacturers('c1');
    prisma.inventoryManufacturer.findFirst.mockResolvedValueOnce({ id: 'mf1' });
    await expect(svc.createManufacturer('c1', { name: 'Fab' })).rejects.toThrow(ConflictException);
    prisma.inventoryManufacturer.findFirst.mockResolvedValueOnce(null);
    await svc.createManufacturer('c1', { name: 'Fab', country_code: 'cn', website: 'https://f.com', contact_info: 'info' });

    prisma.inventoryManufacturer.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateManufacturer('c1', 'mf1', {})).rejects.toThrow(NotFoundException);
    prisma.inventoryManufacturer.findFirst.mockResolvedValueOnce({ id: 'mf1' }).mockResolvedValueOnce({ id: 'mf2' });
    await expect(svc.updateManufacturer('c1', 'mf1', { name: 'Dup' })).rejects.toThrow(ConflictException);
    prisma.inventoryManufacturer.findFirst.mockResolvedValueOnce({ id: 'mf1' }).mockResolvedValueOnce(null);
    await svc.updateManufacturer('c1', 'mf1', { name: 'Fab2', country_code: 'pe', website: '', contact_info: '', is_active: true });

    prisma.inventoryManufacturer.findFirst.mockResolvedValueOnce(null);
    await expect(svc.deleteManufacturer('c1', 'mf1')).rejects.toThrow(NotFoundException);
    prisma.inventoryManufacturer.findFirst.mockResolvedValueOnce({ id: 'mf1' });
    await svc.deleteManufacturer('c1', 'mf1');

    // Etiquetas
    prisma.inventoryTag.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 't1' }]);
    prisma.inventoryTag.create.mockRejectedValueOnce(new Error('dup'));
    await svc.listTags('c1');
    prisma.inventoryTag.findMany.mockResolvedValueOnce([{ id: 't1' }]);
    await svc.listTags('c1');

    prisma.inventoryTag.findFirst.mockResolvedValueOnce({ id: 't1', name: 'tag1' });
    await expect(svc.createTag('c1', { name: 'Tag1' })).resolves.toEqual({ id: 't1', name: 'tag1' });
    prisma.inventoryTag.findFirst.mockResolvedValueOnce(null);
    await svc.createTag('c1', { name: 'Tag2', color: 'blue' });

    prisma.inventoryTag.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateTag('c1', 't1', {})).rejects.toThrow(NotFoundException);
    prisma.inventoryTag.findFirst.mockResolvedValueOnce({ id: 't1' }).mockResolvedValueOnce({ id: 't2' });
    await expect(svc.updateTag('c1', 't1', { name: 'dup' })).rejects.toThrow(ConflictException);
    prisma.inventoryTag.findFirst.mockResolvedValueOnce({ id: 't1' }).mockResolvedValueOnce(null);
    await svc.updateTag('c1', 't1', { name: 'new-tag', color: 'amber' });

    prisma.inventoryTag.findFirst.mockResolvedValueOnce(null);
    await expect(svc.deleteTag('c1', 't1')).rejects.toThrow(NotFoundException);
    prisma.inventoryTag.findFirst.mockResolvedValueOnce({ id: 't1' });
    await svc.deleteTag('c1', 't1');
  });
});
