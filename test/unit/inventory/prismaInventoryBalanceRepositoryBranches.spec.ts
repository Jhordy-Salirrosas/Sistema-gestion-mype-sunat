import { PrismaInventoryBalanceRepository } from '../../../src/modules/inventory/infrastructure/persistence/prismaInventoryBalanceRepository';
import { InventoryBalanceEntity } from '../../../src/modules/inventory/domain/entities/inventoryBalanceEntity';

describe('PrismaInventoryBalanceRepository (ramas completas)', () => {
  it('cubre findByWarehouseAndProduct y upsertBalance', async () => {
    const prisma: any = {
      inventoryBalance: {
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
          id: 'b1',
          company_id: 'c1',
          warehouse_id: 'w1',
          product_id: 'p1',
          current_stock: 10,
          average_unit_cost: 5,
          total_inventory_value: 50,
          last_movement_at: null,
          updated_at: new Date(),
        }),
        upsert: jest.fn().mockResolvedValue({
          id: 'b1',
          company_id: 'c1',
          warehouse_id: 'w1',
          product_id: 'p1',
          current_stock: 10,
          average_unit_cost: 5,
          total_inventory_value: 50,
          last_movement_at: new Date(),
          updated_at: new Date(),
        }),
      },
    };
    const repo = new PrismaInventoryBalanceRepository(prisma);

    expect(await repo.findByWarehouseAndProduct('w1', 'p1', 'c1')).toBeNull();
    const found = await repo.findByWarehouseAndProduct('w1', 'p1', 'c1');
    expect(found?.currentStock).toBe(10);

    const entity = new InventoryBalanceEntity({
      id: 'b1',
      companyId: 'c1',
      warehouseId: 'w1',
      productId: 'p1',
      currentStock: 10,
      averageUnitCost: 5,
      totalInventoryValue: 50,
    });
    const upserted = await repo.upsertBalance(entity);
    expect(upserted.totalInventoryValue).toBe(50);
  });

  it('cubre findAllByCompany con filas completas, campos nulos y productos sin balance', async () => {
    const prisma: any = {
      inventoryBalance: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'b1',
            company_id: 'c1',
            warehouse_id: 'w1',
            product_id: 'p1',
            current_stock: 5,
            average_unit_cost: 10,
            total_inventory_value: 50,
            last_movement_at: new Date(),
            updated_at: new Date(),
            warehouse: { warehouse_code: 'ALM-01' },
            product: {
              sku: 'SKU1',
              description: 'Prod 1',
              origin_type: 'IMPORTADO',
              is_service: false,
              brand: 'B',
              model: 'M',
              category: 'C',
              manufacturer: 'MF',
              country_of_origin: 'CN',
              tags: ['tag'],
              barcode: '123',
              hs_code: '8471',
              weight_kg: 1.5,
              volume_m3: 0.2,
              tax_affectation: '10',
              cost_price: 8,
              sale_price: 15,
              wholesale_price: 12,
              promo_price: 13,
              commission_rate: 5,
              min_price: 10,
              warehouse_location: 'A1',
              attributes: [{ k: 'v' }],
              sunat_type_code: '01',
              sunat_unit_code: 'NIU',
              min_stock_alert: 2,
            },
          },
          {
            id: 'b2',
            company_id: 'c1',
            warehouse_id: 'w1',
            product_id: 'p2',
            current_stock: 1,
            average_unit_cost: 1,
            total_inventory_value: 1,
            last_movement_at: null,
            updated_at: new Date(),
            warehouse: null,
            product: null,
          },
        ]),
      },
      inventoryProduct: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'p1', sku: 'SKU1' },
          {
            id: 'p3',
            sku: 'SKU3',
            description: 'Sin stock full',
            origin_type: 'NACIONAL',
            is_service: false,
            weight_kg: 2,
            volume_m3: 1,
            cost_price: 5,
            sale_price: 10,
            wholesale_price: 9,
            promo_price: 8,
            commission_rate: 3,
            min_price: 7,
            attributes: ['a'],
            min_stock_alert: 1,
          },
          {
            id: 'p4',
            sku: 'SKU4',
            description: 'Sin stock min',
            origin_type: 'NACIONAL',
            is_service: false,
          },
        ]),
      },
      inventoryWarehouse: {
        findFirst: jest.fn().mockResolvedValueOnce({ id: 'w1', warehouse_code: 'ALM-01' }).mockResolvedValueOnce(null),
      },
    };

    const repo = new PrismaInventoryBalanceRepository(prisma);
    const all = await repo.findAllByCompany('c1');
    expect(all).toHaveLength(4);
    expect(all[1].sku).toBe('SIN-SKU');
    expect(all[2].id).toBe('sin-stock-p3');

    prisma.inventoryBalance.findMany.mockResolvedValueOnce([]);
    prisma.inventoryProduct.findMany.mockResolvedValueOnce([{ id: 'p5', sku: 'SKU5', description: 'D5' }]);
    const fallbackWh = await repo.findAllByCompany('c1');
    expect(fallbackWh[0].warehouseCode).toBe('ALM-01');
  });
});
