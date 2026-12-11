import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { InventoryStocksController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryStocksController';
import { SunatTable6VO } from '../../../src/modules/inventory/domain/value-objects/sunatTable6Vo';

describe('CP-INV-01 | Gestionar Catálogo de Productos y Existencias', () => {
  const companyId = 'c-1';
  let controller: InventoryStocksController;
  let prismaMock: any;

  beforeEach(() => {
    prismaMock = {
      inventoryProduct: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      inventoryMovement: { count: jest.fn() },
    };
    controller = new InventoryStocksController({} as any, {} as any, {} as any, prismaMock as any, {} as any);
  });

  it('CP-INV-01-01 | Escenario principal: lista productos y valida unidades oficiales SUNAT Tabla 6 (NIU, GLI, BAL)', async () => {
    prismaMock.inventoryProduct.findMany.mockResolvedValue([
      {
        id: 'p-1',
        sku: 'POR-120',
        description: 'Porcelanato',
        barcode: '7751234567890',
        is_service: false,
        is_inventory: true,
        sunat_unit_code: 'NIU',
        cost_price: 25.5,
        sale_price: 45,
        has_detraction: false,
        discount_rate: 0,
      },
    ]);

    const res = await controller.listAllProducts(companyId);
    expect(res).toHaveLength(1);
    expect(res[0].sku).toBe('POR-120');
    expect(() => new SunatTable6VO('GLI')).not.toThrow();
    expect(() => new SunatTable6VO('BAL')).not.toThrow();
  });

  it('CP-INV-01-02 | Escenario alternativo: valida registro de producto con SKU único y precios coherentes', async () => {
    prismaMock.inventoryProduct.findFirst.mockResolvedValue(null);
    prismaMock.inventoryProduct.create.mockResolvedValue({ id: 'p-new', sku: 'PIN-01' });

    const created = await controller.registerProduct(
      {
        sku: 'PIN-01',
        description: 'Pintura Esmalte Galón',
        sunat_unit_code: 'GLI',
        sunat_type_code: '01',
        cost_price: 20,
        sale_price: 45,
        is_service: false,
      } as any,
      companyId,
    );
    expect(created.sku).toBe('PIN-01');
  });

  it('CP-INV-01-03 | Escenario de error: rechaza SKU duplicado (409), SPN inválido (400) o consulta sin companyId (401)', async () => {
    prismaMock.inventoryProduct.findFirst.mockResolvedValue({ id: 'p-dup', sku: 'PIN-01' });
    await expect(
      controller.registerProduct(
        { sku: 'PIN-01', description: 'Dup', sunat_unit_code: 'NIU', sunat_type_code: '01' } as any,
        companyId,
      ),
    ).rejects.toThrow(ConflictException);

    prismaMock.inventoryProduct.findFirst.mockResolvedValue(null);
    await expect(
      controller.registerProduct(
        {
          sku: 'IMP-01',
          description: 'Imp',
          origin_type: 'IMPORTADO',
          sunat_unit_code: 'NIU',
          sunat_type_code: '01',
          hs_code: '123',
        } as any,
        companyId,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(controller.listAllProducts(undefined)).rejects.toThrow(UnauthorizedException);
  });
});
