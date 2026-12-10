import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { InventoryStocksController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryStocksController';
import { SunatTable6VO } from '../../../src/modules/inventory/domain/value-objects/sunatTable6Vo';

describe('InventoryStocksController - listAllProducts', () => {
  let controller: InventoryStocksController;
  let prismaMock: any;

  beforeEach(() => {
    prismaMock = {
      inventoryProduct: {
        findMany: jest.fn(),
      },
    };

    controller = new InventoryStocksController(
      {} as any,
      {} as any,
      {} as any,
      prismaMock as any,
      {} as any,
    );
  });

  it('debe lanzar UnauthorizedException si no se envía companyId', async () => {
    await expect(controller.listAllProducts(undefined)).rejects.toThrow(UnauthorizedException);
  });

  it('debe listar productos con mapeo de campos booleanos y precios', async () => {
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
        sale_price: 45.0,
        has_detraction: true,
        detraction_code: '009',
        detraction_rate: 10,
        discount_rate: 5,
      },
      {
        id: 'p-2',
        sku: 'SRV-AGENCIA',
        description: 'Agencia',
        is_service: true,
        is_inventory: false,
        sunat_unit_code: 'ZZ',
        cost_price: null,
        sale_price: null,
        has_detraction: false,
        detraction_code: null,
        detraction_rate: null,
        discount_rate: 0,
      },
    ]);

    const result = await controller.listAllProducts('c-1');

    expect(prismaMock.inventoryProduct.findMany).toHaveBeenCalledWith({
      where: {
        company_id: 'c-1',
        is_active: true,
      },
      orderBy: { sku: 'asc' },
    });
    expect(result).toHaveLength(2);
    expect(result[0].isInventory).toBe(true);
    expect(result[0].barcode).toBe('7751234567890');
    expect(result[0].costPrice).toBe(25.5);
    expect(result[0].hasDetraction).toBe(true);
    expect(result[0].detractionCode).toBe('009');
    expect(result[0].detractionRate).toBe(10);
    expect(result[0].discountRate).toBe(5);
    expect(result[1].isService).toBe(true);
    expect(result[1].costPrice).toBeUndefined();
    expect(result[1].hasDetraction).toBe(false);
    expect(result[1].discountRate).toBe(0);
  });

  it('debe excluir servicios si includeServices es false', async () => {
    prismaMock.inventoryProduct.findMany.mockResolvedValue([]);

    await controller.listAllProducts('c-1', 'false');

    expect(prismaMock.inventoryProduct.findMany).toHaveBeenCalledWith({
      where: {
        company_id: 'c-1',
        is_active: true,
        is_service: false,
      },
      orderBy: { sku: 'asc' },
    });
  });

  it('SunatTable6VO acepta todas las unidades del catálogo incluyendo BAL, BLS, CIL, BOT, FDO, ROL y GLI', () => {
    for (const code of ['BAL', 'BLS', 'CIL', 'BOT', 'FDO', 'ROL', 'GLI', 'NIU']) {
      expect(SunatTable6VO.isValid(code)).toBe(true);
    }
  });

  it('registerProduct valida SKU duplicado, unidad SUNAT, SPN 10 dígitos, precios coherentes y detracción SPOT', async () => {
    prismaMock.inventoryProduct.findFirst = jest.fn().mockResolvedValueOnce({ id: 'existing-1' });
    await expect(
      controller.registerProduct(
        { sku: 'PIN-ANY-01', description: 'Pintura Galón', sunat_unit_code: 'GLI' } as any,
        'c-1',
      ),
    ).rejects.toThrow(ConflictException);

    await expect(
      controller.registerProduct(
        { sku: 'NEW-01', description: 'Producto', sunat_unit_code: 'NO_EXISTE' } as any,
        'c-1',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.registerProduct(
        {
          sku: 'IMP-01',
          description: 'Producto Importado',
          origin_type: 'IMPORTADO',
          hs_code: '1234',
          sunat_unit_code: 'NIU',
        } as any,
        'c-1',
      ),
    ).rejects.toThrow(/10 dígitos/i);

    await expect(
      controller.registerProduct(
        {
          sku: 'PRC-01',
          description: 'Precio Incoherente',
          sunat_unit_code: 'NIU',
          sale_price: 50,
          min_price: 80,
        } as any,
        'c-1',
      ),
    ).rejects.toThrow(/precio mínimo/i);

    await expect(
      controller.registerProduct(
        {
          sku: 'DET-01',
          description: 'Con Detracción Incompleta',
          sunat_unit_code: 'NIU',
          has_detraction: true,
        } as any,
        'c-1',
      ),
    ).rejects.toThrow(/Catálogo 54/i);
  });
});
