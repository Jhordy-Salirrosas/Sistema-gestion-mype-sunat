import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../database/prismaService';
import {
  INVENTORY_PRODUCT_REPOSITORY_PORT,
  type IInventoryProductRepositoryPort,
} from '../../domain/ports/IInventoryProductRepositoryPort';
import {
  INVENTORY_MOVEMENT_REPOSITORY_PORT,
  type IInventoryMovementRepositoryPort,
} from '../../domain/ports/IInventoryMovementRepositoryPort';
import {
  INVENTORY_BALANCE_REPOSITORY_PORT,
  type IInventoryBalanceRepositoryPort,
} from '../../domain/ports/IInventoryBalanceRepositoryPort';
import { QueryKardexLedgerDto } from '../dto/queryKardexLedgerDto';
import { FifoCostEngine, type CostLayer } from '../../domain/rules/FifoCostEngine';

@Injectable()
export class GetProductKardexLedgerUseCase {
  constructor(
    @Inject(INVENTORY_PRODUCT_REPOSITORY_PORT)
    private readonly productRepository: IInventoryProductRepositoryPort,
    @Inject(INVENTORY_MOVEMENT_REPOSITORY_PORT)
    private readonly movementRepository: IInventoryMovementRepositoryPort,
    @Inject(INVENTORY_BALANCE_REPOSITORY_PORT)
    private readonly balanceRepository: IInventoryBalanceRepositoryPort,
    private readonly prisma: PrismaService,
  ) {}

  async execute(query: QueryKardexLedgerDto, companyId: string) {
    if (!companyId) throw new BadRequestException('company_id requerido.');

    let product = null;
    if (query.product_id) {
      product = await this.productRepository.findById(query.product_id, companyId);
    } else if (query.sku) {
      product = await this.productRepository.findBySku(query.sku, companyId);
    }

    if (!product) {
      throw new NotFoundException('Producto no encontrado para el Kardex.');
    }

    const startDate = query.start_date ? new Date(query.start_date) : undefined;
    const endDate = query.end_date
      ? new Date(
          /^\d{4}-\d{2}-\d{2}$/.test(query.end_date.trim())
            ? `${query.end_date.trim()}T23:59:59.999Z`
            : query.end_date,
        )
      : undefined;

    if (startDate && Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('start_date no es una fecha válida.');
    }
    if (endDate && Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('end_date no es una fecha válida.');
    }
    if (startDate && endDate && startDate.getTime() > endDate.getTime()) {
      throw new BadRequestException('La fecha inicial (start_date) no puede ser mayor a la fecha final (end_date).');
    }

    const rawMovements = await this.movementRepository.findMovementsByProduct(
      product.id!,
      companyId,
      startDate,
      endDate,
    );

    const warehouseFilter = query.warehouse_code?.trim().toUpperCase();
    const movements = warehouseFilter
      ? rawMovements.filter((m: any) => (m.warehouseCode ?? 'ALM-01').toUpperCase() === warehouseFilter)
      : rawMovements;

    const balanceRows = await this.prisma.inventoryBalance.findMany({
      where: {
        product_id: product.id!,
        company_id: companyId,
      },
      include: {
        warehouse: true,
      },
    });

    const filteredBalanceRows = warehouseFilter
      ? balanceRows.filter((b) => (b.warehouse?.warehouse_code ?? 'ALM-01').toUpperCase() === warehouseFilter)
      : balanceRows;

    const totalStock = filteredBalanceRows.reduce((acc, b) => acc + Number(b.current_stock), 0);
    const totalValuation = filteredBalanceRows.reduce((acc, b) => acc + Number(b.total_inventory_value), 0);
    const averageCost = totalStock > 0 ? totalValuation / totalStock : 0;

    const warehouseBalances = balanceRows.map((b) => ({
      warehouseCode: b.warehouse?.warehouse_code ?? 'ALM-01',
      warehouseDescription: b.warehouse?.description ?? 'Almacén Principal',
      stock: Number(b.current_stock),
      averageCost: Number(b.average_unit_cost),
      totalValue: Number(b.total_inventory_value),
    }));

    let metodo: 'PROMEDIO' | 'FIFO';
    if (query.metodo === 'FIFO' || query.metodo === 'PROMEDIO') {
      metodo = query.metodo;
    } else {
      const company = await (this.prisma as any).company?.findUnique?.({
        where: { id: companyId },
        select: { inventory_cost_method: true },
      });
      metodo = company?.inventory_cost_method === 'FIFO' ? 'FIFO' : 'PROMEDIO';
    }

    // Separar las capas FIFO por almacén para no mezclar costos ni stock entre almacenes.
    const layersByWarehouse = new Map<string, CostLayer[]>();
    const movimientosCalculados = movements.map((m: any) => {
      if (metodo !== 'FIFO') return m;
      const whKey = (m.warehouseCode ?? 'ALM-01').toUpperCase();
      const currentLayers = layersByWarehouse.get(whKey) ?? [];
      const resultado = FifoCostEngine.calculate({
        layers: currentLayers,
        movementDirection: m.direction,
        quantity: Number(m.quantity),
        unitCost: Number(m.unitCost),
      });
      layersByWarehouse.set(whKey, resultado.layers);
      return {
        ...m,
        unitCost: resultado.movementUnitCost,
        totalCost: resultado.movementTotalCost,
        resultingStock: resultado.resultingStock,
        resultingUnitCost: resultado.resultingAverageCost,
        resultingTotalValue: resultado.resultingTotalValue,
      };
    });

    let fifoStock = 0;
    let fifoValue = 0;
    for (const whLayers of layersByWarehouse.values()) {
      for (const c of whLayers) {
        fifoStock += c.quantity;
        fifoValue += c.quantity * c.unitCost;
      }
    }
    const resumen = metodo === 'FIFO'
      ? { totalStock: fifoStock, averageCost: fifoStock > 0 ? fifoValue / fifoStock : 0, totalValuation: fifoValue, warehouseBalances }
      : { totalStock, averageCost, totalValuation, warehouseBalances };

    return {
      costMethod: metodo,
      product: {
        id: product.id,
        sku: product.sku,
        description: product.description,
        sunatTypeCode: product.sunatTypeCode,
        sunatUnitCode: product.sunatUnitCode,
      },
      summary: resumen,
      movements: movimientosCalculados.map((m: any) => ({
        id: m.id,
        warehouseCode: m.warehouseCode ?? 'ALM-01',
        movementNumber: m.movementNumber,
        movementDate: m.movementDate,
        operationTypeCode: m.operationTypeCode,
        documentTypeCode: m.documentTypeCode,
        documentSerial: m.documentSerial,
        documentNumber: m.documentNumber,
        direction: m.direction,
        quantity: m.quantity,
        unitCost: m.unitCost,
        totalCost: m.totalCost,
        previousStock: m.previousStock,
        resultingStock: m.resultingStock,
        resultingAverageCost: m.resultingUnitCost,
        resultingTotalValue: m.resultingTotalValue,
        sourceReferenceId: m.sourceReferenceId,
        notes: m.notes,
      })),
    };
  }
}

