import { PrismaService } from '../../../../database/prismaService';
import { Prisma } from '../../../../generated/client/client';
import { PrismaInventoryWarehouseRepository } from '../../infrastructure/persistence/prismaInventoryWarehouseRepository';
import { PrismaInventoryProductRepository } from '../../infrastructure/persistence/prismaInventoryProductRepository';
import { PrismaInventoryBalanceRepository } from '../../infrastructure/persistence/prismaInventoryBalanceRepository';
import { PrismaInventoryMovementRepository } from '../../infrastructure/persistence/prismaInventoryMovementRepository';
import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  INVENTORY_WAREHOUSE_REPOSITORY_PORT,
  type IInventoryWarehouseRepositoryPort,
} from '../../domain/ports/IInventoryWarehouseRepositoryPort';
import {
  INVENTORY_PRODUCT_REPOSITORY_PORT,
  type IInventoryProductRepositoryPort,
} from '../../domain/ports/IInventoryProductRepositoryPort';
import {
  INVENTORY_BALANCE_REPOSITORY_PORT,
  type IInventoryBalanceRepositoryPort,
} from '../../domain/ports/IInventoryBalanceRepositoryPort';
import {
  INVENTORY_MOVEMENT_REPOSITORY_PORT,
  type IInventoryMovementRepositoryPort,
} from '../../domain/ports/IInventoryMovementRepositoryPort';
import { RegisterManualMovementDto } from '../dto/registerManualMovementDto';
import { MovingWeightedAverageEngine } from '../../domain/rules/MovingWeightedAverageEngine';
import { InventoryMovementEntity } from '../../domain/entities/inventoryMovementEntity';
import { InventoryBalanceEntity } from '../../domain/entities/inventoryBalanceEntity';
import { InventoryCostLayerService } from '../services/inventoryCostLayerService';
import { GenerateAccountingEntryUseCase } from '../../../accounting/application/use-cases/generateAccountingEntryUseCase';
import { PrismaAccountingRepository } from '../../../accounting/infrastructure/prismaAccountingRepository';

@Injectable()
export class RegisterManualMovementUseCase {
  constructor(
    @Inject(INVENTORY_WAREHOUSE_REPOSITORY_PORT)
    private readonly warehouseRepository: IInventoryWarehouseRepositoryPort,
    @Inject(INVENTORY_PRODUCT_REPOSITORY_PORT)
    private readonly productRepository: IInventoryProductRepositoryPort,
    @Inject(INVENTORY_BALANCE_REPOSITORY_PORT)
    private readonly balanceRepository: IInventoryBalanceRepositoryPort,
    @Inject(INVENTORY_MOVEMENT_REPOSITORY_PORT)
    private readonly movementRepository: IInventoryMovementRepositoryPort,
    private readonly costLayers?: InventoryCostLayerService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly accounting?: GenerateAccountingEntryUseCase,
  ) {}

  enTransaccion(tx: Prisma.TransactionClient): RegisterManualMovementUseCase {
    const scoped = tx as unknown as PrismaService;
    const scopedAccounting =
      this.accounting instanceof GenerateAccountingEntryUseCase
        ? new GenerateAccountingEntryUseCase(new PrismaAccountingRepository(scoped))
        : this.accounting;
    return new RegisterManualMovementUseCase(
      new PrismaInventoryWarehouseRepository(scoped),
      new PrismaInventoryProductRepository(scoped),
      new PrismaInventoryBalanceRepository(scoped),
      new PrismaInventoryMovementRepository(scoped),
      new InventoryCostLayerService(scoped).enTransaccion(tx),
      undefined,
      scopedAccounting,
    );
  }

  async execute(dto: RegisterManualMovementDto, companyId: string): Promise<{ movementId: string | undefined; movementNumber: string; sku: string; direction: string; quantity: number; unitCost: number; totalCost: number; resultingStock: number; resultingAverageCost: number; resultingTotalValue: number; accountingEntryId?: string }> {
    if (this.prisma) return this.prisma.$transaction(tx => this.enTransaccion(tx).execute(dto, companyId), { timeout: 30000 });
    if (!companyId) throw new BadRequestException('company_id requerido.');

    const warehouse = dto.warehouse_code?.trim()
      ? await this.warehouseRepository.findByCode(dto.warehouse_code.trim(), companyId)
      : await this.warehouseRepository.ensureDefaultWarehouse(companyId);
    if (!warehouse) {
      throw new NotFoundException(`El almacén "${dto.warehouse_code}" no existe en su empresa.`);
    }

    const cleanSku = dto.sku.trim().toUpperCase();
    const product = await this.productRepository.findBySku(cleanSku, companyId);
    if (!product) {
      throw new NotFoundException(`El producto con SKU "${dto.sku}" no existe.`);
    }
    if (product.isService || product.isInventory === false) {
      throw new BadRequestException(
        `El SKU "${product.sku}" corresponde a un servicio y no admite movimientos físicos de stock.`,
      );
    }

    const opCode = (dto.operation_type_code || '').trim();
    if (dto.direction === 'ENTRADA' && ['01', '12', '13', '14', '15', '22'].includes(opCode)) {
      throw new BadRequestException(
        `El código de operación SUNAT "${opCode}" corresponde a una SALIDA, no a una ENTRADA.`,
      );
    }
    if (dto.direction === 'SALIDA' && ['02', '16', '21'].includes(opCode)) {
      throw new BadRequestException(
        `El código de operación SUNAT "${opCode}" corresponde a una ENTRADA, no a una SALIDA.`,
      );
    }

    if (this.costLayers) await this.costLayers.bloquear(companyId, warehouse.id!, product.id!);

    const balance = await this.balanceRepository.findByWarehouseAndProduct(
      warehouse.id!,
      product.id!,
      companyId,
    );

    const prevStock = balance?.currentStock ?? 0;
    const prevAvgCost = balance?.averageUnitCost ?? 0;
    const prevTotalVal = balance?.totalInventoryValue ?? 0;

    if (dto.direction === 'ENTRADA' && dto.unit_cost == null) {
      if (!(prevStock > 0) || !Number.isFinite(prevAvgCost)) throw new BadRequestException('Ingreso sin costo acreditado: informe el costo o registre un saldo previo valorizado.');
      dto = { ...dto, unit_cost: prevAvgCost };
    }

    let calculation;
    const metodo = this.costLayers ? await this.costLayers.metodo(companyId) : 'PROMEDIO';
    try {
      if (metodo === 'FIFO' && this.costLayers) {
        const capas = await this.costLayers.capas(companyId, warehouse.id!, product.id!);
        const r = this.costLayers.calcular(capas, dto.direction, dto.quantity, dto.unit_cost);
        calculation = {
          movementQuantity: dto.quantity,
          movementUnitCost: r.movementUnitCost,
          movementTotalCost: r.movementTotalCost,
          resultingStock: r.resultingStock,
          resultingAverageCost: r.resultingAverageCost,
          resultingTotalValue: r.resultingTotalValue,
        };
      } else {
        calculation = MovingWeightedAverageEngine.calculate({
          previousStock: prevStock,
          previousAverageCost: prevAvgCost,
          previousTotalValue: prevTotalVal,
          movementDirection: dto.direction,
          quantity: dto.quantity,
          unitCost: dto.unit_cost,
        });
      }
    } catch (err: any) {
      throw new BadRequestException(err.message);
    }

    const movementNumber = `MOV-${Date.now().toString().slice(-6)}-${product.sku.replace(/\s+/g, '')}`;
    const movDate = dto.movement_date ? new Date(dto.movement_date) : new Date();
    if (Number.isNaN(movDate.getTime())) {
      throw new BadRequestException('La fecha del movimiento no es válida.');
    }

    const movement = new InventoryMovementEntity({
      companyId,
      warehouseId: warehouse.id!,
      productId: product.id!,
      movementNumber,
      movementDate: movDate,
      operationTypeCode: dto.operation_type_code,
      documentTypeCode: dto.document_type_code,
      documentSerial: dto.document_serial,
      documentNumber: dto.document_number,
      direction: dto.direction,
      quantity: calculation.movementQuantity,
      unitCost: calculation.movementUnitCost,
      totalCost: calculation.movementTotalCost,
      previousStock: prevStock,
      previousUnitCost: prevAvgCost,
      previousTotalValue: prevTotalVal,
      resultingStock: calculation.resultingStock,
      resultingUnitCost: calculation.resultingAverageCost,
      resultingTotalValue: calculation.resultingTotalValue,
      notes: dto.notes,
      // TA-68: el puente de facturación manda aquí el número de la factura que
      // originó la salida, y es lo que hace idempotente el registro.
      sourceReferenceId: dto.source_reference_id,
    });

    const savedMovement = await this.movementRepository.create(movement);

    if (this.costLayers) {
      if (dto.direction === 'ENTRADA') {
        await this.costLayers.registrarEntrada(companyId, warehouse.id!, product.id!, dto.quantity, calculation.movementUnitCost, savedMovement.id);
      } else if (metodo === 'FIFO') {
        await this.costLayers.consumir(companyId, warehouse.id!, product.id!, dto.quantity);
      }
    }

    await this.balanceRepository.upsertBalance(
      new InventoryBalanceEntity({
        id: balance?.id,
        companyId,
        warehouseId: warehouse.id!,
        productId: product.id!,
        currentStock: calculation.resultingStock,
        averageUnitCost: calculation.resultingAverageCost,
        totalInventoryValue: calculation.resultingTotalValue,
        lastMovementAt: movDate,
      }),
    );

    let accountingEntryId: string | undefined;
    // Solo generar asiento aquí para movimientos manuales directos (los puentes de facturación pasan source_reference_id).
    if (this.accounting && !dto.source_reference_id && calculation.movementTotalCost > 0) {
      const amount = Math.round((Number(calculation.movementTotalCost) + Number.EPSILON) * 100) / 100;
      if (amount > 0) {
        const entryDateStr = movDate.toISOString().slice(0, 10);
        const periodStr = entryDateStr.slice(0, 7);
        const { debitAccount, debitName, creditAccount, creditName } = this.resolveManualAccountingAccounts(
          dto.direction,
          opCode,
        );
        const entry = await this.accounting.execute({
          companyId,
          period: periodStr,
          entryDate: entryDateStr,
          journalCode: 'OPV',
          glosa: `Movimiento manual Kardex ${savedMovement.movementNumber} (${product.sku}, Op. ${opCode})${
            dto.notes ? ` · ${dto.notes}` : ''
          }`,
          sourceModule: 'INVENTORY',
          sourceReferenceId: savedMovement.movementNumber,
          idempotencyKey: `manual-mov:${savedMovement.id ?? savedMovement.movementNumber}`,
          lines: [
            {
              lineOrder: 1,
              accountCode: debitAccount,
              accountName: debitName,
              debitAmount: amount,
              creditAmount: 0,
            },
            {
              lineOrder: 2,
              accountCode: creditAccount,
              accountName: creditName,
              debitAmount: 0,
              creditAmount: amount,
            },
          ],
        });
        accountingEntryId = entry?.id;
      }
    }

    return {
      movementId: savedMovement.id,
      movementNumber: savedMovement.movementNumber,
      sku: product.sku,
      direction: savedMovement.direction,
      quantity: savedMovement.quantity,
      unitCost: savedMovement.unitCost,
      totalCost: savedMovement.totalCost,
      resultingStock: savedMovement.resultingStock,
      resultingAverageCost: savedMovement.resultingUnitCost,
      resultingTotalValue: savedMovement.resultingTotalValue,
      accountingEntryId,
    };
  }

  private resolveManualAccountingAccounts(direction: 'ENTRADA' | 'SALIDA', opCode: string) {
    if (direction === 'ENTRADA') {
      if (opCode === '19') {
        return {
          debitAccount: '20111',
          debitName: 'Mercaderías manufacturadas',
          creditAccount: '711',
          creditName: 'Variación de la producción almacenada',
        };
      }
      if (opCode === '02') {
        return {
          debitAccount: '20111',
          debitName: 'Mercaderías manufacturadas',
          creditAccount: '4212',
          creditName: 'Facturas y comprobantes por pagar',
        };
      }
      if (opCode === '16') {
        return {
          debitAccount: '20111',
          debitName: 'Mercaderías manufacturadas',
          creditAccount: '5011',
          creditName: 'Capital social - Saldo inicial',
        };
      }
      return {
        debitAccount: '20111',
        debitName: 'Mercaderías manufacturadas',
        creditAccount: '759',
        creditName: 'Otros ingresos de gestión (Devoluciones / Sobrantes)',
      };
    }

    if (opCode === '10') {
      return {
        debitAccount: '6111',
        debitName: 'Mercaderías - Variación de existencias',
        creditAccount: '20111',
        creditName: 'Mercaderías manufacturadas',
      };
    }
    if (opCode === '25') {
      return {
        debitAccount: '4212',
        debitName: 'Facturas por pagar (Devolución a proveedor)',
        creditAccount: '20111',
        creditName: 'Mercaderías manufacturadas',
      };
    }
    if (opCode === '01') {
      return {
        debitAccount: '69111',
        debitName: 'Costo de ventas - Mercaderías',
        creditAccount: '20111',
        creditName: 'Mercaderías manufacturadas',
      };
    }
    return {
      debitAccount: '659',
      debitName: 'Otros gastos de gestión (Mermas / Desmedros / Retiros)',
      creditAccount: '20111',
      creditName: 'Mercaderías manufacturadas',
    };
  }
}

