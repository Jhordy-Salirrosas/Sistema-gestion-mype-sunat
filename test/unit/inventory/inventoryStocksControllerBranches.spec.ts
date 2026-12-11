import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InventoryStocksController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryStocksController';

function createMocks() {
  const listStockUseCase = { execute: jest.fn().mockResolvedValue([]) };
  const getKardexUseCase = { execute: jest.fn().mockResolvedValue({ movements: [] }) };
  const productRepository = {};
  const warehouseAccess = { allowedCodes: jest.fn().mockResolvedValue(['ALM-01']) };
  const prisma: any = {
    inventoryWarehouse: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'wh1', warehouse_code: 'ALM-01' }),
    },
    inventoryProduct: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ id: 'prod1', sku: 'SKU-1' }),
      update: jest.fn().mockResolvedValue({ id: 'prod1', sku: 'SKU-1' }),
      delete: jest.fn().mockResolvedValue({ id: 'prod1' }),
    },
    inventoryProductVariant: {
      create: jest.fn().mockResolvedValue({ id: 'v1' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ id: 'v1', is_active: false }),
    },
    inventoryProductPresentation: {
      create: jest.fn().mockResolvedValue({ id: 'pr1' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    inventoryProductSupplier: {
      create: jest.fn().mockResolvedValue({ id: 'ps1' }),
      upsert: jest.fn().mockResolvedValue({ id: 'ps1' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    inventoryBalance: {
      upsert: jest.fn().mockResolvedValue({ id: 'bal1' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    inventoryMovement: {
      count: jest.fn().mockResolvedValue(0),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $executeRaw: jest.fn().mockResolvedValue(0),
    invoice: { count: jest.fn().mockResolvedValue(0) },
    invoiceItem: { count: jest.fn().mockResolvedValue(0) },
    $transaction: jest.fn(async (fn: any) => fn(prisma)),
  };
  const controller = new InventoryStocksController(
    listStockUseCase as never,
    getKardexUseCase as never,
    productRepository as never,
    prisma,
    warehouseAccess as never,
  );
  return { controller, prisma, listStockUseCase, getKardexUseCase };
}

describe('InventoryStocksController (ramas completas)', () => {
  it('valida companyId y user en endpoints de lectura y listado', async () => {
    const { controller, prisma } = createMocks();

    await expect(controller.listWarehouses(undefined, undefined)).rejects.toThrow(UnauthorizedException);
    await controller.listWarehouses('c1', { sub: 'u1' } as never);

    await expect(controller.listStock(undefined)).rejects.toThrow(UnauthorizedException);
    await controller.listStock('c1');

    await expect(controller.listAllProducts(undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findMany.mockResolvedValueOnce([
      {
        id: 'p1',
        sku: 'SKU-1',
        description: 'Prod 1',
        barcode: '123',
        is_service: false,
        is_inventory: true,
        sunat_unit_code: 'NIU',
        cost_price: 10,
        sale_price: 20,
        hs_code: '8471',
        has_detraction: true,
        detraction_code: '022',
        detraction_rate: 12,
        discount_rate: 5,
      },
      {
        id: 'p2',
        sku: 'SKU-2',
        description: 'Prod 2',
        is_service: true,
        is_inventory: false,
      },
    ]);
    const prods = await controller.listAllProducts('c1', 'false');
    expect(prods).toHaveLength(2);
    expect(prods[0].costPrice).toBe(10);
    expect(prods[1].unitCode).toBe('NIU');

    await expect(controller.getProductBySku('SKU-1', undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    await expect(controller.getProductBySku('SKU-1', 'c1')).rejects.toThrow(NotFoundException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1' });
    await expect(controller.getProductBySku('SKU-1', 'c1')).resolves.toEqual({ id: 'p1' });
  });

  it('valida reglas de negocio en registerProduct y crea variantes, presentaciones, proveedores y saldo inicial', async () => {
    const { controller, prisma } = createMocks();

    await expect(controller.registerProduct({ sku: 'A', description: 'D' } as never, undefined)).rejects.toThrow(UnauthorizedException);
    await expect(controller.registerProduct({ sku: 'A B', description: 'D' } as never, 'c1')).rejects.toThrow(BadRequestException);
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D', sunat_unit_code: 'XXX' } as never, 'c1')).rejects.toThrow(BadRequestException);
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D', origin_type: 'IMPORTADO', hs_code: '1234' } as never, 'c1')).rejects.toThrow(BadRequestException);
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D', cost_price: -1 } as never, 'c1')).rejects.toThrow(BadRequestException);
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D', discount_rate: 150 } as never, 'c1')).rejects.toThrow(BadRequestException);
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D', sale_price: 10, min_price: 20 } as never, 'c1')).rejects.toThrow(BadRequestException);
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D', sale_price: 10, promo_price: 20 } as never, 'c1')).rejects.toThrow(BadRequestException);
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D', has_detraction: true } as never, 'c1')).rejects.toThrow(BadRequestException);
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D', has_detraction: true, detraction_code: '022', detraction_rate: 0 } as never, 'c1')).rejects.toThrow(BadRequestException);

    // SKU duplicado
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'dup' });
    await expect(controller.registerProduct({ sku: 'SKU-1', description: 'D' } as never, 'c1')).rejects.toThrow(ConflictException);

    // Creación completa con variantes, presentaciones, proveedores y creación de almacén ALM-01
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    prisma.inventoryProductVariant.create.mockRejectedValueOnce(new Error('ignore'));
    prisma.inventoryProductSupplier.create.mockRejectedValueOnce(new Error('ignore'));
    await controller.registerProduct(
      {
        sku: 'SKU-10',
        description: 'Laptop',
        origin_type: 'IMPORTADO',
        hs_code: '8471.30.00.00',
        sunat_unit_code: 'NIU',
        cost_price: 100,
        sale_price: 200,
        min_price: 150,
        promo_price: 180,
        has_detraction: true,
        detraction_code: '022',
        detraction_rate: 12,
        variants: [{ variant_name: 'Negro' }],
        presentations: [
          { presentation_name: 'Unidad Individual', factor: 1 },
          { presentation_name: 'Caja x 10', factor: 10 },
        ],
        suppliers: [{ supplier_id: 'sup1' }],
      } as never,
      'c1',
    );
    expect(prisma.inventoryWarehouse.create).toHaveBeenCalled();
    expect(prisma.inventoryBalance.upsert).toHaveBeenCalled();
  });

  it('cubre updateProduct, suppliers, presentations, deleteProduct, getKardex y variants', async () => {
    const { controller, prisma } = createMocks();

    // updateProduct
    await expect(controller.updateProduct('SKU-1', {}, undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    await expect(controller.updateProduct('SKU-1', {}, 'c1')).rejects.toThrow(NotFoundException);

    // updateProduct simple (sin cambio de is_service/is_inventory) con variantes, presentaciones y proveedores
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1', sku: 'SKU-1', is_inventory: true });
    await controller.updateProduct(
      'SKU-1',
      {
        description: 'Actualizado',
        has_detraction: false,
        detraction_code: '',
        detraction_rate: 0,
        discount_rate: 5,
        attributes: [],
        variants: [{ variant_name: 'Rojo' }],
        presentations: [{ presentation_name: 'Pack', factor: 6 }],
        suppliers: [{ supplier_id: 'sup1' }],
      } as never,
      'c1',
    );

    // updateProduct cambiando is_service dentro de transacción
    prisma.inventoryProduct.findFirst
      .mockResolvedValueOnce({ id: 'p1', sku: 'SKU-1', is_inventory: true })
      .mockResolvedValueOnce({ id: 'p1', sku: 'SKU-1', is_inventory: true });
    await controller.updateProduct('SKU-1', { is_service: false } as never, 'c1');

    // addProductSupplier / deleteProductSupplier
    await expect(controller.addProductSupplier('SKU-1', {} as never, undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    await expect(controller.addProductSupplier('SKU-1', {} as never, 'c1')).rejects.toThrow(NotFoundException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1' });
    await controller.addProductSupplier('SKU-1', { supplier_id: 'sup1' } as never, 'c1');

    await expect(controller.deleteProductSupplier('SKU-1', 'sup1', undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    await expect(controller.deleteProductSupplier('SKU-1', 'sup1', 'c1')).rejects.toThrow(NotFoundException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1' });
    await controller.deleteProductSupplier('SKU-1', 'sup1', 'c1');

    // addProductPresentation / deleteProductPresentation
    await expect(controller.addProductPresentation('SKU-1', {} as never, undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    await expect(controller.addProductPresentation('SKU-1', {} as never, 'c1')).rejects.toThrow(NotFoundException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1' });
    await controller.addProductPresentation('SKU-1', { presentation_name: 'Caja', factor: 12 } as never, 'c1');

    await expect(controller.deleteProductPresentation('SKU-1', 'pr1', undefined)).rejects.toThrow(UnauthorizedException);
    await controller.deleteProductPresentation('SKU-1', 'pr1', 'c1');

    // deleteProduct: not found, con movimientos (DEACTIVATED) y sin movimientos (DELETED)
    await expect(controller.deleteProduct('SKU-1', undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    await expect(controller.deleteProduct('SKU-1', 'c1')).rejects.toThrow(NotFoundException);

    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1' });
    prisma.inventoryMovement.count.mockResolvedValueOnce(3);
    const deactivated = await controller.deleteProduct('SKU-1', 'c1');
    expect(deactivated.action).toBe('DEACTIVATED');

    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1' });
    prisma.inventoryMovement.count.mockResolvedValueOnce(0);
    const deleted = await controller.deleteProduct('SKU-1', 'c1');
    expect(deleted.action).toBe('DELETED');

    // getKardex
    await expect(controller.getKardex('SKU-1', undefined, undefined, undefined)).rejects.toThrow(UnauthorizedException);
    await expect(controller.getKardex('SKU-1', undefined, undefined, 'c1', 'UEPS' as never)).rejects.toThrow(BadRequestException);
    await controller.getKardex('SKU-1', '2026-01-01', '2026-12-31', 'c1', 'FIFO', 'ALM-01');

    // variants
    await expect(controller.listProductVariants('SKU-1', undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    await expect(controller.listProductVariants('SKU-1', 'c1')).rejects.toThrow(NotFoundException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1' });
    await controller.listProductVariants('SKU-1', 'c1');

    await expect(controller.addProductVariant('SKU-1', {} as never, undefined)).rejects.toThrow(UnauthorizedException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce(null);
    await expect(controller.addProductVariant('SKU-1', {} as never, 'c1')).rejects.toThrow(NotFoundException);
    prisma.inventoryProduct.findFirst.mockResolvedValueOnce({ id: 'p1', sku: 'SKU-1' });
    await controller.addProductVariant('SKU-1', { variant_name: 'Azul' } as never, 'c1');

    await expect(controller.deleteProductVariant('SKU-1', 'v1', undefined)).rejects.toThrow(UnauthorizedException);
    await controller.deleteProductVariant('SKU-1', 'v1', 'c1');
  });
});
