import { UnauthorizedException } from '@nestjs/common';
import { InventoryCatalogsController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryCatalogsController';

describe('InventoryCatalogsController (ramas completas)', () => {
  const service = {
    listSunatUnits: jest.fn().mockResolvedValue([]),
    listSunatExistenceTypes: jest.fn().mockResolvedValue([]),
    listBrands: jest.fn().mockResolvedValue([]),
    createBrand: jest.fn().mockResolvedValue({}),
    updateBrand: jest.fn().mockResolvedValue({}),
    deleteBrand: jest.fn().mockResolvedValue({}),
    listModels: jest.fn().mockResolvedValue([]),
    createModel: jest.fn().mockResolvedValue({}),
    updateModel: jest.fn().mockResolvedValue({}),
    deleteModel: jest.fn().mockResolvedValue({}),
    listCategories: jest.fn().mockResolvedValue([]),
    createCategory: jest.fn().mockResolvedValue({}),
    updateCategory: jest.fn().mockResolvedValue({}),
    deleteCategory: jest.fn().mockResolvedValue({}),
    listManufacturers: jest.fn().mockResolvedValue([]),
    createManufacturer: jest.fn().mockResolvedValue({}),
    updateManufacturer: jest.fn().mockResolvedValue({}),
    deleteManufacturer: jest.fn().mockResolvedValue({}),
    listTags: jest.fn().mockResolvedValue([]),
    createTag: jest.fn().mockResolvedValue({}),
    updateTag: jest.fn().mockResolvedValue({}),
    deleteTag: jest.fn().mockResolvedValue({}),
    listAuthorizedResponsibles: jest.fn().mockResolvedValue({}),
  };

  const ctrl = new InventoryCatalogsController(service as never);

  it('valida companyId y delega todos los endpoints', async () => {
    await ctrl.listUnits();
    await ctrl.listExistenceTypes();

    const calls: Array<() => Promise<unknown>> = [
      () => ctrl.listBrands(undefined),
      () => ctrl.createBrand({ name: 'B' }, undefined),
      () => ctrl.updateBrand('1', {}, undefined),
      () => ctrl.deleteBrand('1', undefined),
      () => ctrl.listModels(undefined),
      () => ctrl.createModel({ name: 'M' }, undefined),
      () => ctrl.updateModel('1', {}, undefined),
      () => ctrl.deleteModel('1', undefined),
      () => ctrl.listCategories(undefined),
      () => ctrl.createCategory({ name: 'C' }, undefined),
      () => ctrl.updateCategory('1', {}, undefined),
      () => ctrl.deleteCategory('1', undefined),
      () => ctrl.listManufacturers(undefined),
      () => ctrl.createManufacturer({ name: 'MF' }, undefined),
      () => ctrl.updateManufacturer('1', {}, undefined),
      () => ctrl.deleteManufacturer('1', undefined),
      () => ctrl.listTags(undefined),
      () => ctrl.createTag({ name: 'T' }, undefined),
      () => ctrl.updateTag('1', {}, undefined),
      () => ctrl.deleteTag('1', undefined),
      () => ctrl.listResponsibles(undefined),
    ];

    for (const fn of calls) {
      await expect(fn()).rejects.toThrow(UnauthorizedException);
    }

    await ctrl.listBrands('c1');
    await ctrl.createBrand({ name: 'B' }, 'c1');
    await ctrl.updateBrand('1', {}, 'c1');
    await ctrl.deleteBrand('1', 'c1');
    await ctrl.listModels('c1');
    await ctrl.createModel({ name: 'M' }, 'c1');
    await ctrl.updateModel('1', {}, 'c1');
    await ctrl.deleteModel('1', 'c1');
    await ctrl.listCategories('c1');
    await ctrl.createCategory({ name: 'C' }, 'c1');
    await ctrl.updateCategory('1', {}, 'c1');
    await ctrl.deleteCategory('1', 'c1');
    await ctrl.listManufacturers('c1');
    await ctrl.createManufacturer({ name: 'MF' }, 'c1');
    await ctrl.updateManufacturer('1', {}, 'c1');
    await ctrl.deleteManufacturer('1', 'c1');
    await ctrl.listTags('c1');
    await ctrl.createTag({ name: 'T' }, 'c1');
    await ctrl.updateTag('1', {}, 'c1');
    await ctrl.deleteTag('1', 'c1');
    await ctrl.listResponsibles('c1');
  });
});
