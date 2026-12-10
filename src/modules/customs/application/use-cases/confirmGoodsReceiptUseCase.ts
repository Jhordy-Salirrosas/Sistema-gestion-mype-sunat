import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  GOODS_RECEIPT_REPOSITORY_PORT,
  type IGoodsReceiptRepositoryPort,
} from '../../domain/ports/goodsReceiptRepositoryPort';
import {
  CUSTOMS_EVENT_PUBLISHER_PORT,
  type ICustomsEventPublisherPort,
} from '../../domain/ports/customsEventPublisherPort';
import {
  CUSTOMS_REPOSITORY_PORT,
  type ICustomsRepositoryPort,
} from '../../domain/ports/customsRepositoryPort';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';
import { ConfirmGoodsReceiptDto } from '../dto/confirmGoodsReceiptDto';
import {
  GoodsReceiptEntity,
  GoodsReceiptItemEntity,
} from '../../domain/entities/goodsReceiptEntity';
import { GoodsReceiptConfirmedEvent } from '../../domain/events/GoodsReceiptConfirmedEvent';

@Injectable()
export class ConfirmGoodsReceiptUseCase {
  constructor(
    @Inject(GOODS_RECEIPT_REPOSITORY_PORT)
    private readonly goodsReceiptRepository: IGoodsReceiptRepositoryPort,
    @Inject(CUSTOMS_EVENT_PUBLISHER_PORT)
    private readonly eventPublisher: ICustomsEventPublisherPort,
    @Inject(CUSTOMS_REPOSITORY_PORT)
    private readonly customsRepository: ICustomsRepositoryPort,
    @Optional()
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository?: ICustomsShipmentRepositoryPort,
  ) {}

  async execute(dto: ConfirmGoodsReceiptDto, companyId: string): Promise<GoodsReceiptEntity> {
    // 1. Validar que la DAM exista y pertenezca a la empresa
    const declaration = await this.customsRepository.findDeclarationById(
      dto.declarationId,
      companyId,
    );
    if (!declaration) {
      throw new NotFoundException(
        `Declaración aduanera (DAM) con ID '${dto.declarationId}' no encontrada para esta empresa.`,
      );
    }

    const resolvedDeclarationId = declaration.id ?? dto.declarationId;
    const existingReceipts = await this.goodsReceiptRepository.listByCompany(companyId, {
      declarationId: resolvedDeclarationId,
    });
    if (Array.isArray(existingReceipts) && existingReceipts.length > 0) {
      throw new BadRequestException(
        `Ya existe un Acta de Recepción confirmada (${existingReceipts[0].receiptNumber || 'REC'}) para esta DAM.`,
      );
    }

    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('El Acta de Recepción debe incluir al menos un ítem.');
    }

    for (const it of dto.items) {
      const received = Number(it.receivedQuantity ?? 0);
      const damaged = Number(it.damagedQuantity ?? 0);
      const declared = Number(it.declaredQuantity ?? 0);
      if (received < 0 || damaged < 0) {
        throw new BadRequestException(
          `Ítem ${it.productCode}: las cantidades recibida y averiada no pueden ser negativas.`,
        );
      }
      if (damaged > received) {
        throw new BadRequestException(
          `Ítem ${it.productCode}: la cantidad averiada (${damaged}) no puede superar a la recibida (${received}).`,
        );
      }
      if ((damaged > 0 || received !== declared) && !it.discrepancyReason?.trim()) {
        throw new BadRequestException(
          `Ítem ${it.productCode}: debes ingresar una observación/motivo de rampa cuando existen faltantes, sobrantes o mermas.`,
        );
      }
    }

    // 2. Construir ítems de recepción física con cálculo de discrepancias
    const items = dto.items.map(
      (it) =>
        new GoodsReceiptItemEntity({
          customsItemId: it.customsItemId,
          productCode: it.productCode,
          commercialDescription: it.commercialDescription,
          declaredQuantity: it.declaredQuantity,
          receivedQuantity: it.receivedQuantity,
          damagedQuantity: it.damagedQuantity ?? 0,
          discrepancyReason: it.discrepancyReason,
          unitCode: it.unitCode ?? 'NIU',
          destinationType: it.destinationType ?? 'MERCADERIA',
        }),
    );

    // 3. Crear entidad de recepción física
    const resolvedShipmentId = dto.shipmentId ?? declaration.shipmentId;
    const receipt = new GoodsReceiptEntity({
      companyId,
      receiptNumber: dto.receiptNumber,
      declarationId: resolvedDeclarationId,
      shipmentId: resolvedShipmentId,
      warehouseCode: dto.warehouseCode ?? 'ALM-01',
      receptionType: dto.receptionType ?? 'TOTAL',
      responsibleName: dto.responsibleName,
      responsibleDni: dto.responsibleDni,
      containerNumber: dto.containerNumber,
      sealNumber: dto.sealNumber,
      observations: dto.observations,
      items,
    });

    // 4. Persistir en base de datos
    const savedReceipt = await this.goodsReceiptRepository.save(receipt);

    // 5. Registrar hito y sincronizar Etapas 11 (Retiro) y 12 (Recepción) en Apartado 2
    if (resolvedShipmentId && this.shipmentRepository) {
      const totalConforming = items.reduce(
        (acc, it) => acc + Math.max(0, it.receivedQuantity - it.damagedQuantity),
        0,
      );
      const totalDamaged = items.reduce((acc, it) => acc + it.damagedQuantity, 0);

      await this.shipmentRepository.addEvent({
        shipmentId: resolvedShipmentId,
        eventType: 'RECEPCION_ALMACEN',
        eventTimestamp: new Date(),
        registeredBy: dto.responsibleName || 'ALMACEN_CENTRAL',
        referenceCode: savedReceipt.receiptNumber,
        eventValue: `Almacén: ${savedReceipt.warehouseCode} | Conforme: ${totalConforming} | Merma: ${totalDamaged} | ${dto.observations || 'Sin obs.'}`,
      });

      if (this.shipmentRepository.syncLinkedOrderFromShipment) {
        await this.shipmentRepository.syncLinkedOrderFromShipment(resolvedShipmentId, companyId, {
          stageIndex: 11,
          stageName: 'Retiro',
          documentType: 'GUIA_RETIRO',
          documentNumber: dto.sealNumber || `RET-${savedReceipt.receiptNumber}`,
          fileName: `RETIRO_${savedReceipt.receiptNumber}.pdf`,
          registeredBy: dto.responsibleName || 'ALMACEN_CENTRAL',
        });
        await this.shipmentRepository.syncLinkedOrderFromShipment(resolvedShipmentId, companyId, {
          stageIndex: 12,
          stageName: 'Recepción',
          documentType: 'ACTA_RECEPCION',
          documentNumber: savedReceipt.receiptNumber,
          fileName: `ACTA_${savedReceipt.receiptNumber}.pdf`,
          registeredBy: dto.responsibleName || 'ALMACEN_CENTRAL',
        });
      }
    }

    // 6. Publicar evento de dominio
    await this.eventPublisher.publishReceiptConfirmed(
      new GoodsReceiptConfirmedEvent({
        companyId,
        goodsReceiptId: savedReceipt.id ?? dto.receiptNumber,
        receiptNumber: savedReceipt.receiptNumber,
        declarationId: savedReceipt.declarationId,
        shipmentId: savedReceipt.shipmentId,
        warehouseCode: savedReceipt.warehouseCode,
        receptionDate: savedReceipt.receptionDate,
        status: savedReceipt.status,
        items: savedReceipt.items.map((it) => ({
          productCode: it.productCode,
          commercialDescription: it.commercialDescription,
          declaredQuantity: it.declaredQuantity,
          receivedQuantity: it.receivedQuantity,
          damagedQuantity: it.damagedQuantity,
          unitCode: it.unitCode,
          destinationType: it.destinationType,
        })),
      }),
    );

    return savedReceipt;
  }
}

