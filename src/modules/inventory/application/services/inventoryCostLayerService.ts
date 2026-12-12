import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '../../../../generated/client/client';
import { PrismaService } from '../../../../database/prismaService';
import { FifoCostEngine, type CostLayer } from '../../domain/rules/FifoCostEngine';
import { MovingWeightedAverageEngine } from '../../domain/rules/MovingWeightedAverageEngine';

const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Persistencia de capas FIFO y motor de configuración y recálculo de costeo. */
@Injectable()
export class InventoryCostLayerService {
  constructor(private readonly prisma: PrismaService) {}

  async metodo(companyId: string): Promise<'PROMEDIO' | 'FIFO'> {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { inventory_cost_method: true },
    });
    return company?.inventory_cost_method === 'FIFO' ? 'FIFO' : 'PROMEDIO';
  }

  async capas(companyId: string, warehouseId: string, productId: string): Promise<CostLayer[]> {
    const rows = await this.prisma.inventoryCostLayer.findMany({
      where: { company_id: companyId, warehouse_id: warehouseId, product_id: productId, quantity_remaining: { gt: 0 } },
      orderBy: [{ entry_order: 'asc' }],
    });
    return rows.map((r) => ({ quantity: Number(r.quantity_remaining), unitCost: Number(r.unit_cost) }));
  }

  private transaccional = false;
  private ultimaEntradaMs = 0;

  enTransaccion(tx: Prisma.TransactionClient): InventoryCostLayerService {
    const service = new InventoryCostLayerService(tx as unknown as PrismaService);
    service.transaccional = true;
    return service;
  }

  async bloquear(companyId: string, warehouseId: string, productId: string) {
    await this.prisma.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`inventory:${companyId}:${warehouseId}`}, 0))`;
    await this.prisma.$executeRaw`SELECT id FROM inventory_balances WHERE company_id = ${companyId} AND warehouse_id = ${warehouseId} AND product_id = ${productId} FOR UPDATE`;
  }

  async registrarEntrada(companyId: string, warehouseId: string, productId: string, quantity: number, unitCost: number, sourceMovementId?: string): Promise<Prisma.InventoryCostLayerGetPayload<object>> {
    if (!this.transaccional && this.prisma.$transaction) return this.prisma.$transaction(tx => this.enTransaccion(tx).registrarEntrada(companyId, warehouseId, productId, quantity, unitCost, sourceMovementId));
    if (!Number.isFinite(unitCost) || unitCost < 0 || !(quantity > 0)) throw new BadRequestException('Ingreso sin costo acreditado o cantidad válida.');
    await this.bloquear(companyId, warehouseId, productId);
    this.ultimaEntradaMs = Math.max(Date.now(), this.ultimaEntradaMs + 1);
    return this.prisma.inventoryCostLayer.create({
      data: { company_id: companyId, warehouse_id: warehouseId, product_id: productId, quantity_remaining: quantity, unit_cost: unitCost, source_movement_id: sourceMovementId, created_at: new Date(this.ultimaEntradaMs) },
    });
  }

  async consumir(companyId: string, warehouseId: string, productId: string, quantity: number): Promise<{ quantity: number; unitCost: number }[]> {
    if (!this.transaccional && this.prisma.$transaction) return this.prisma.$transaction(tx => this.enTransaccion(tx).consumir(companyId, warehouseId, productId, quantity));
    if (!Number.isFinite(quantity) || !(quantity > 0)) throw new BadRequestException('Cantidad de consumo inválida.');
    await this.bloquear(companyId, warehouseId, productId);
    const capas = await this.prisma.inventoryCostLayer.findMany({
      where: { company_id: companyId, warehouse_id: warehouseId, product_id: productId, quantity_remaining: { gt: 0 } },
      orderBy: [{ entry_order: 'asc' }],
    });
    let pendiente = new Prisma.Decimal(quantity);
    const disponible = capas.reduce((s, c) => s.plus(c.quantity_remaining), new Prisma.Decimal(0));
    if (disponible.lessThan(pendiente)) throw new BadRequestException('Capas de costo insuficientes: consumo pendiente, no se modificó inventario.');
    const consumidas: { quantity: number; unitCost: number }[] = [];
    for (const capa of capas) {
      if (pendiente.isZero()) break;
      const usar = Prisma.Decimal.min(capa.quantity_remaining, pendiente);
      await this.prisma.inventoryCostLayer.update({ where: { id: capa.id }, data: { quantity_remaining: new Prisma.Decimal(capa.quantity_remaining).minus(usar).toNumber() } });
      consumidas.push({ quantity: usar.toNumber(), unitCost: Number(capa.unit_cost) });
      pendiente = pendiente.minus(usar);
    }
    return consumidas;
  }

  calcular(layers: CostLayer[], direction: 'ENTRADA' | 'SALIDA', quantity: number, unitCost?: number) {
    return FifoCostEngine.calculate({ layers, movementDirection: direction, quantity, unitCost });
  }

  /**
   * Obtiene la configuración actual del método de costeo y métricas del inventario.
   */
  async getCostConfig(companyId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: {
        id: true,
        ruc: true,
        legal_name: true,
        trade_name: true,
        inventory_cost_method: true,
        updated_at: true,
      },
    });

    const [productsCount, warehousesCount, movementsCount, balances] = await Promise.all([
      this.prisma.inventoryProduct.count({
        where: { company_id: companyId, is_active: true },
      }),
      this.prisma.inventoryWarehouse.count({
        where: { company_id: companyId },
      }),
      this.prisma.inventoryMovement.count({
        where: { company_id: companyId, archived_at: null },
      }),
      this.prisma.inventoryBalance.findMany({
        where: { company_id: companyId },
        select: { total_inventory_value: true },
      }),
    ]);

    const totalValuationPen = balances.reduce(
      (acc, b) => acc + Number(b.total_inventory_value || 0),
      0,
    );

    return {
      currentMethod: (company?.inventory_cost_method === 'FIFO' ? 'FIFO' : 'PROMEDIO') as 'PROMEDIO' | 'FIFO',
      companyRuc: company?.ruc || '',
      companyName: company?.legal_name || company?.trade_name || '',
      productsCount,
      warehousesCount,
      movementsCount,
      totalInventoryValuePen: r2(totalValuationPen),
      lastRecalculatedAt: company?.updated_at?.toISOString() || null,
    };
  }

  /**
   * Actualiza el método de costeo preferido de la empresa.
   */
  async updateCostMethod(companyId: string, method: 'PROMEDIO' | 'FIFO') {
    if (method !== 'PROMEDIO' && method !== 'FIFO') {
      throw new BadRequestException('Método de costeo inválido. Debe ser PROMEDIO o FIFO.');
    }
    await this.prisma.company.update({
      where: { id: companyId },
      data: { inventory_cost_method: method },
    });
    return {
      success: true,
      method,
      message: `Método de valuación actualizado a ${
        method === 'FIFO' ? 'PEPS (Primeras Entradas, Primeras Salidas)' : 'Costo Promedio Ponderado Móvil'
      }. Se recomienda ejecutar un recálculo de costeo.`,
    };
  }

  /**
   * Ejecuta el recálculo integral de costos y saldos para todos los productos y almacenes.
   * Reproduce cronológicamente los movimientos valorizados recalculando según el método especificado.
   */
  async recalculateCosting(companyId: string, targetMethod?: 'PROMEDIO' | 'FIFO') {
    const method = targetMethod ?? (await this.metodo(companyId));
    if (method !== 'PROMEDIO' && method !== 'FIFO') {
      throw new BadRequestException('Método de costeo inválido. Debe ser PROMEDIO o FIFO.');
    }

    const executeInTx = async (tx: any) => {
      if (tx.$executeRaw) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`inventory:recalc:${companyId}`}, 0))`;
      }

      // Valuación previa total
      const initialBalances = await tx.inventoryBalance.findMany({
        where: { company_id: companyId },
        select: { total_inventory_value: true },
      });
      const previousValuationPen = r2(
        initialBalances.reduce((acc: number, b: any) => acc + Number(b.total_inventory_value || 0), 0),
      );

      // Obtener todos los movimientos de la empresa ordenados cronológicamente
      const rawMovements = await tx.inventoryMovement.findMany({
        where: { company_id: companyId, archived_at: null },
        orderBy: [{ movement_date: 'asc' }, { created_at: 'asc' }],
        select: {
          id: true,
          warehouse_id: true,
          product_id: true,
          direction: true,
          operation_type_code: true,
          source_reference_id: true,
          quantity: true,
          unit_cost: true,
          total_cost: true,
          movement_date: true,
        },
      });

      // Verificar períodos contables cerrados antes de revaluar movimientos
      const closedPeriods: Array<{ period: string }> =
        (await tx.accountingPeriod?.findMany?.({
          where: { company_id: companyId, status: 'CERRADO' },
          select: { period: true },
        })) ?? [];
      if (closedPeriods.length > 0 && rawMovements.length > 0) {
        const closedSet = new Set(closedPeriods.map((p) => p.period));
        const closedAffected = rawMovements.find((m: any) => {
          const d = new Date(m.movement_date);
          const p = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
          return closedSet.has(p);
        });
        if (closedAffected) {
          const d = new Date(closedAffected.movement_date);
          const periodLabel = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
          throw new BadRequestException(
            `No se puede recalcular el costeo porque existen movimientos en el período contable cerrado ${periodLabel}. Reabra el período antes de revaluar.`,
          );
        }
      }

      if (targetMethod) {
        await tx.company.update({
          where: { id: companyId },
          data: { inventory_cost_method: targetMethod },
        });
      }

      // Procesar en orden cronológico global para propagar el costo de salida ('22') a la entrada ('21') en transferencias
      const movements = [...rawMovements].sort((a: any, b: any) => {
        const dateDiff = new Date(a.movement_date).getTime() - new Date(b.movement_date).getTime();
        if (dateDiff !== 0) return dateDiff;
        const aOp = a.operation_type_code === '22' ? 0 : a.operation_type_code === '21' ? 2 : 1;
        const bOp = b.operation_type_code === '22' ? 0 : b.operation_type_code === '21' ? 2 : 1;
        return aOp - bOp;
      });

      const stateByWhProd = new Map<
        string,
        {
          warehouseId: string;
          productId: string;
          layers: CostLayer[];
          runningStock: number;
          runningCost: number;
          runningTotalValue: number;
          lastMovementDate: Date | null;
        }
      >();
      const transferCostByRef = new Map<string, number>();
      const uniqueProducts = new Set<string>();
      const clearedFifoKeys = new Set<string>();
      let movementsProcessed = 0;

      for (const mov of movements) {
        const key = `${mov.warehouse_id}:${mov.product_id}`;
        uniqueProducts.add(mov.product_id);

        if (method === 'FIFO' && !clearedFifoKeys.has(key)) {
          clearedFifoKeys.add(key);
          await tx.inventoryCostLayer.deleteMany({
            where: {
              company_id: companyId,
              warehouse_id: mov.warehouse_id,
              product_id: mov.product_id,
            },
          });
        }

        const state = stateByWhProd.get(key) ?? {
          warehouseId: mov.warehouse_id,
          productId: mov.product_id,
          layers: [],
          runningStock: 0,
          runningCost: 0,
          runningTotalValue: 0,
          lastMovementDate: null,
        };
        state.lastMovementDate = mov.movement_date;

        // Si es entrada por transferencia interna ('21') y ya se recalculó su salida ('22'), propagar el costo real
        let effectiveMov = mov;
        if (
          mov.direction === 'ENTRADA' &&
          mov.operation_type_code === '21' &&
          mov.source_reference_id
        ) {
          const transferKey = `${mov.source_reference_id}:${mov.product_id}`;
          const propagatedCost = transferCostByRef.get(transferKey);
          if (propagatedCost !== undefined) {
            effectiveMov = { ...mov, unit_cost: propagatedCost };
          }
        }

        const step = this.calculateRecalculationStep(method, effectiveMov, {
          runningStock: state.runningStock,
          runningCost: state.runningCost,
          runningTotalValue: state.runningTotalValue,
          layers: state.layers,
        });
        state.layers = step.layers;

        if (
          mov.direction === 'SALIDA' &&
          mov.operation_type_code === '22' &&
          mov.source_reference_id
        ) {
          transferCostByRef.set(`${mov.source_reference_id}:${mov.product_id}`, step.calcUnitCost);
        }

        await tx.inventoryMovement.update({
          where: { id: mov.id },
          data: {
            unit_cost: step.calcUnitCost,
            total_cost: step.calcTotalCost,
            previous_stock: state.runningStock,
            previous_unit_cost: state.runningCost,
            previous_total_value: state.runningTotalValue,
            resulting_stock: step.resultingStock,
            resulting_unit_cost: step.resultingCost,
            resulting_total_value: step.resultingValue,
          },
        });

        state.runningStock = step.resultingStock;
        state.runningCost = step.resultingCost;
        state.runningTotalValue = step.resultingValue;
        stateByWhProd.set(key, state);
        movementsProcessed++;
      }

      for (const state of stateByWhProd.values()) {
        if (method === 'FIFO') {
          for (const layer of state.layers) {
            if (layer.quantity > 0) {
              await tx.inventoryCostLayer.create({
                data: {
                  company_id: companyId,
                  warehouse_id: state.warehouseId,
                  product_id: state.productId,
                  quantity_remaining: layer.quantity,
                  unit_cost: layer.unitCost,
                },
              });
            }
          }
        }

        await tx.inventoryBalance.upsert({
          where: {
            company_id_warehouse_id_product_id: {
              company_id: companyId,
              warehouse_id: state.warehouseId,
              product_id: state.productId,
            },
          },
          create: {
            company_id: companyId,
            warehouse_id: state.warehouseId,
            product_id: state.productId,
            current_stock: state.runningStock,
            average_unit_cost: state.runningCost,
            total_inventory_value: state.runningTotalValue,
            last_movement_at: state.lastMovementDate,
          },
          update: {
            current_stock: state.runningStock,
            average_unit_cost: state.runningCost,
            total_inventory_value: state.runningTotalValue,
            last_movement_at: state.lastMovementDate,
          },
        });
      }

      const finalBalances = await tx.inventoryBalance.findMany({
        where: { company_id: companyId },
        select: { total_inventory_value: true },
      });
      const newValuationPen = r2(
        finalBalances.reduce((acc: number, b: any) => acc + Number(b.total_inventory_value || 0), 0),
      );

      return {
        success: true,
        method,
        productsCount: uniqueProducts.size,
        movementsCount: movementsProcessed,
        previousValuationPen,
        newValuationPen,
        differencePen: r2(newValuationPen - previousValuationPen),
        recalculatedAt: new Date().toISOString(),
      };
    };

    return this.prisma.$transaction
      ? this.prisma.$transaction((tx) => executeInTx(tx))
      : executeInTx(this.prisma);
  }

  private calculateRecalculationStep(
    method: 'PROMEDIO' | 'FIFO',
    mov: { direction: string; quantity: unknown; unit_cost: unknown },
    state: {
      runningStock: number;
      runningCost: number;
      runningTotalValue: number;
      layers: CostLayer[];
    },
  ) {
    const qty = r4(Number(mov.quantity));
    const originalUnitCost = r4(Number(mov.unit_cost));
    const { runningStock, runningCost, runningTotalValue } = state;
    let layers = state.layers;

    if (method === 'PROMEDIO') {
      if (mov.direction === 'ENTRADA') {
        const calc = MovingWeightedAverageEngine.calculate({
          previousStock: runningStock,
          previousAverageCost: runningCost,
          previousTotalValue: runningTotalValue,
          movementDirection: 'ENTRADA',
          quantity: qty,
          unitCost: originalUnitCost,
        });
        return {
          layers,
          calcUnitCost: calc.movementUnitCost,
          calcTotalCost: calc.movementTotalCost,
          resultingStock: calc.resultingStock,
          resultingCost: calc.resultingAverageCost,
          resultingValue: calc.resultingTotalValue,
        };
      }
      if (runningStock <= 0) {
        return {
          layers,
          calcUnitCost: 0,
          calcTotalCost: 0,
          resultingStock: r4(runningStock - qty),
          resultingCost: 0,
          resultingValue: 0,
        };
      }
      const calc = MovingWeightedAverageEngine.calculate({
        previousStock: runningStock,
        previousAverageCost: runningCost,
        previousTotalValue: runningTotalValue,
        movementDirection: 'SALIDA',
        quantity: Math.min(qty, runningStock),
      });
      return {
        layers,
        calcUnitCost: calc.movementUnitCost,
        calcTotalCost: calc.movementTotalCost,
        resultingStock: calc.resultingStock,
        resultingCost: calc.resultingAverageCost,
        resultingValue: calc.resultingTotalValue,
      };
    }

    if (mov.direction === 'ENTRADA') {
      const r = FifoCostEngine.calculate({
        layers,
        movementDirection: 'ENTRADA',
        quantity: qty,
        unitCost: originalUnitCost,
      });
      layers = r.layers;
      return {
        layers,
        calcUnitCost: r.movementUnitCost,
        calcTotalCost: r.movementTotalCost,
        resultingStock: r.resultingStock,
        resultingCost: r.resultingAverageCost,
        resultingValue: r.resultingTotalValue,
      };
    }

    if (layers.length === 0) {
      return {
        layers,
        calcUnitCost: 0,
        calcTotalCost: 0,
        resultingStock: r4(runningStock - qty),
        resultingCost: 0,
        resultingValue: 0,
      };
    }

    const avail = layers.reduce((s, l) => s + l.quantity, 0);
    const consumeQty = Math.min(qty, avail);
    if (consumeQty <= 0) {
      return {
        layers,
        calcUnitCost: originalUnitCost,
        calcTotalCost: r2(qty * originalUnitCost),
        resultingStock: runningStock,
        resultingCost: runningCost,
        resultingValue: runningTotalValue,
      };
    }

    const r = FifoCostEngine.calculate({
      layers,
      movementDirection: 'SALIDA',
      quantity: consumeQty,
    });
    return {
      layers: r.layers,
      calcUnitCost: r.movementUnitCost,
      calcTotalCost: r.movementTotalCost,
      resultingStock: r.resultingStock,
      resultingCost: r.resultingAverageCost,
      resultingValue: r.resultingTotalValue,
    };
  }
}
