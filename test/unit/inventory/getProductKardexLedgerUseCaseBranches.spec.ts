import { BadRequestException, NotFoundException } from '@nestjs/common';
import { GetProductKardexLedgerUseCase } from '../../../src/modules/inventory/application/use-cases/getProductKardexLedgerUseCase';

function createMocks() {
  const productRepository = {
    findById: jest.fn().mockResolvedValue({ id: 'p1', sku: 'SKU1', description: 'Prod', sunatTypeCode: '01', sunatUnitCode: 'NIU' }),
    findBySku: jest.fn().mockResolvedValue({ id: 'p1', sku: 'SKU1', description: 'Prod', sunatTypeCode: '01', sunatUnitCode: 'NIU' }),
  };
  const movementRepository = {
    findMovementsByProduct: jest.fn().mockResolvedValue([
      {
        id: 'm1',
        warehouseCode: 'ALM-01',
        movementNumber: 'MOV-1',
        movementDate: new Date('2026-10-01'),
        operationTypeCode: '02',
        documentTypeCode: '01',
        documentSerial: 'F001',
        documentNumber: '1',
        direction: 'ENTRADA',
        quantity: 10,
        unitCost: 20,
        totalCost: 200,
        previousStock: 0,
        resultingStock: 10,
        resultingUnitCost: 20,
        resultingTotalValue: 200,
      },
      {
        id: 'm2',
        movementNumber: 'MOV-2',
        movementDate: new Date('2026-10-02'),
        operationTypeCode: '01',
        documentTypeCode: '01',
        documentSerial: 'F001',
        documentNumber: '2',
        direction: 'SALIDA',
        quantity: 4,
        unitCost: 20,
        totalCost: 80,
        previousStock: 10,
        resultingStock: 6,
        resultingUnitCost: 20,
        resultingTotalValue: 120,
      },
    ]),
  };
  const balanceRepository = {};
  const prisma: any = {
    inventoryBalance: {
      findMany: jest.fn().mockResolvedValue([
        { current_stock: 6, average_unit_cost: 20, total_inventory_value: 120, warehouse: { warehouse_code: 'ALM-01', description: 'Principal' } },
        { current_stock: 0, average_unit_cost: 0, total_inventory_value: 0, warehouse: null },
      ]),
    },
    company: {
      findUnique: jest.fn().mockResolvedValue({ inventory_cost_method: 'FIFO' }),
    },
  };
  const uc = new GetProductKardexLedgerUseCase(
    productRepository as never,
    movementRepository as never,
    balanceRepository as never,
    prisma,
  );
  return { uc, productRepository, movementRepository, prisma };
}

describe('GetProductKardexLedgerUseCase (ramas completas)', () => {
  it('valida companyId, producto, fechas y filtros', async () => {
    const { uc, productRepository } = createMocks();

    await expect(uc.execute({ sku: 'SKU1' }, '')).rejects.toThrow(BadRequestException);

    productRepository.findById.mockResolvedValueOnce(null);
    await expect(uc.execute({ product_id: 'p1' }, 'c1')).rejects.toThrow(NotFoundException);

    await expect(uc.execute({ sku: 'SKU1', start_date: 'invalid' }, 'c1')).rejects.toThrow(BadRequestException);
    await expect(uc.execute({ sku: 'SKU1', end_date: 'invalid' }, 'c1')).rejects.toThrow(BadRequestException);
    await expect(uc.execute({ sku: 'SKU1', start_date: '2026-10-10', end_date: '2026-10-01' }, 'c1')).rejects.toThrow(BadRequestException);
  });

  it('calcula kardex en PROMEDIO y FIFO con y sin filtro de almacén y fechas', async () => {
    const { uc, prisma } = createMocks();

    // PROMEDIO explícito con filtro de almacén y fechas YYYY-MM-DD
    const avg = await uc.execute(
      { sku: 'SKU1', start_date: '2026-10-01', end_date: '2026-10-31', warehouse_code: 'ALM-01', metodo: 'PROMEDIO' },
      'c1',
    );
    expect(avg.costMethod).toBe('PROMEDIO');
    expect(avg.summary.totalStock).toBe(6);

    // FIFO heredado de company.inventory_cost_method sin filtro de almacén
    const fifo = await uc.execute({ product_id: 'p1', end_date: '2026-10-31T12:00:00Z' }, 'c1');
    expect(fifo.costMethod).toBe('FIFO');
    expect(fifo.summary.totalStock).toBe(6);

    // Fallback a PROMEDIO cuando company no tiene FIFO y stock es 0
    prisma.company.findUnique.mockResolvedValueOnce({ inventory_cost_method: 'PROMEDIO' });
    prisma.inventoryBalance.findMany.mockResolvedValueOnce([]);
    const empty = await uc.execute({ sku: 'SKU1' }, 'c1');
    expect(empty.costMethod).toBe('PROMEDIO');
    expect(empty.summary.averageCost).toBe(0);
  });
});
