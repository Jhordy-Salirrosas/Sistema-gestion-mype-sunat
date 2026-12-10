import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CUSTOMS_REPOSITORY_PORT,
  type ICustomsRepositoryPort,
} from '../../domain/ports/customsRepositoryPort';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';
import {
  CUSTOMS_SETTLEMENT_REPOSITORY_PORT,
  type ICustomsSettlementRepositoryPort,
} from '../../domain/ports/customsSettlementRepositoryPort';
import { SettlementStatus } from '../../domain/enums/settlementStatus.enum';
import { ShipmentStatus } from '../../domain/enums/shipmentStatus.enum';

@Injectable()
export class GrantDeclarationReleaseUseCase {
  constructor(
    @Inject(CUSTOMS_REPOSITORY_PORT)
    private readonly customsRepository: ICustomsRepositoryPort,
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository: ICustomsShipmentRepositoryPort,
    @Inject(CUSTOMS_SETTLEMENT_REPOSITORY_PORT)
    private readonly settlementRepository: ICustomsSettlementRepositoryPort,
  ) {}

  async execute(
    declarationId: string,
    companyId: string,
    inspectionNotes?: string,
  ): Promise<{
    id: string;
    dua_number: string;
    shipment_id: string;
    shipment_status: ShipmentStatus;
    levante_granted: boolean;
    message: string;
  }> {
    const declaration = await this.customsRepository.findDeclarationById(declarationId, companyId);
    if (!declaration || !declaration.id) {
      throw new NotFoundException(`Declaración aduanera '${declarationId}' no encontrada.`);
    }

    const channel = String(declaration.channel || 'PENDIENTE').toUpperCase();
    if (!['VERDE', 'NARANJA', 'ROJO'].includes(channel)) {
      throw new BadRequestException(
        `Debes asignar el Canal de Control SUNAT (Verde, Naranja o Rojo) a la DAM ${declaration.duaNumber} antes de autorizar el Levante.`,
      );
    }

    if (!declaration.shipmentId) {
      throw new BadRequestException(
        `La DAM ${declaration.duaNumber} no tiene un expediente de embarque vinculado.`,
      );
    }

    const settlements = await this.settlementRepository.findSettlementsByDeclarationId(
      declaration.id,
      companyId,
    );
    const unpaid = settlements.filter(
      (s) => s.status !== SettlementStatus.PAGADA && s.status !== SettlementStatus.ANULADA,
    );
    if (unpaid.length > 0) {
      const pendingAmount = unpaid.reduce((acc, s) => acc + Number(s.amount_pen || 0), 0);
      throw new BadRequestException(
        `No se puede autorizar el Levante: existen ${unpaid.length} liquidación(es) CDA pendientes por S/ ${pendingAmount.toFixed(2)}. Cancela primero los tributos aduaneros.`,
      );
    }

    const shipment = await this.shipmentRepository.findShipmentById(
      declaration.shipmentId,
      companyId,
    );
    if (!shipment) {
      throw new NotFoundException(
        `El expediente vinculado '${declaration.shipmentId}' no fue encontrado.`,
      );
    }

    if (['CON_LEVANTE', 'COSTEADO', 'CERRADO'].includes(shipment.status)) {
      throw new BadRequestException(
        `El expediente ${shipment.shipment_number || declaration.shipmentId} ya cuenta con Levante Autorizado (estado actual: ${shipment.status}).`,
      );
    }

    if (['BORRADOR', 'EN_TRANSITO', 'CANCELADO'].includes(shipment.status)) {
      throw new BadRequestException(
        `El expediente ${shipment.shipment_number || declaration.shipmentId} se encuentra en estado '${shipment.status}' y no es elegible para Levante.`,
      );
    }

    const now = new Date();
    await this.shipmentRepository.updateShipmentStatus(
      declaration.shipmentId,
      companyId,
      ShipmentStatus.CON_LEVANTE,
    );

    await this.shipmentRepository.addEvent({
      shipmentId: declaration.shipmentId,
      eventType: 'LEVANTE',
      eventTimestamp: now,
      registeredBy: 'DESPACHO_SUNAT',
      referenceCode: declaration.duaNumber,
      eventValue: inspectionNotes?.trim()
        ? `Levante Autorizado SUNAT (Canal ${channel}) · ${inspectionNotes.trim()}`
        : `Levante Autorizado SUNAT (Canal ${channel})`,
    });

    if (this.shipmentRepository.syncLinkedOrderFromShipment) {
      await this.shipmentRepository.syncLinkedOrderFromShipment(declaration.shipmentId, companyId, {
        stageIndex: 10,
        stageName: 'Levante',
        documentType: 'LEVANTE_AUTORIZADO',
        documentNumber: `LEVANTE-${declaration.duaNumber}`,
        fileName: `LEVANTE_${declaration.duaNumber}.pdf`,
        registeredBy: 'DESPACHO_SUNAT',
      });
    }

    return {
      id: declaration.id,
      dua_number: declaration.duaNumber,
      shipment_id: declaration.shipmentId,
      shipment_status: ShipmentStatus.CON_LEVANTE,
      levante_granted: true,
      message: `Levante Autorizado concedido para la DAM ${declaration.duaNumber}. El expediente pasó a CON_LEVANTE y habilitó el Paso 5 (Recojo y Almacén).`,
    };
  }
}
