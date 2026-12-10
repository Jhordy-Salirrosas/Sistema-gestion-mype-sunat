import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AddEventDto } from '../dto/addEventDto';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';
import { ShipmentStatus } from '../../domain/enums/shipmentStatus.enum';

const MANIFEST_REGEX = /^[A-Z0-9]+([-/][A-Z0-9]+)*$/;

@Injectable()
export class AddShipmentEventUseCase {
  constructor(
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository: ICustomsShipmentRepositoryPort,
  ) {}

  async execute(shipmentId: string, dto: AddEventDto, companyId: string): Promise<any> {
    const shipment = await this.shipmentRepository.findShipmentById(shipmentId, companyId);
    if (!shipment) {
      throw new NotFoundException(`Expediente con ID '${shipmentId}' no encontrado`);
    }

    const eventDate = new Date(dto.event_timestamp);
    if (Number.isNaN(eventDate.getTime())) {
      throw new BadRequestException('La fecha y hora del hito aduanero no es válida');
    }

    const maxAllowedFuture = Date.now() + 24 * 60 * 60 * 1000;
    if (eventDate.getTime() > maxAllowedFuture) {
      throw new BadRequestException('La fecha y hora del hito no puede ser futura');
    }

    const eventType = dto.event_type?.trim().toUpperCase();
    const closedStatuses = [
      ShipmentStatus.COSTEADO,
      ShipmentStatus.CERRADO,
      ShipmentStatus.CANCELADO,
    ];
    if (closedStatuses.includes(shipment.status as ShipmentStatus) && eventType !== 'REGULARIZACION') {
      throw new BadRequestException(
        `No se pueden registrar hitos logísticos cuando el expediente está en estado '${shipment.status}'`,
      );
    }

    if (
      eventType === 'LEVANTE' &&
      (shipment.status === ShipmentStatus.BORRADOR || shipment.status === ShipmentStatus.EN_TRANSITO)
    ) {
      throw new BadRequestException(
        'No se puede registrar Levante sin haber registrado previamente el Arribo o Despacho Aduanero',
      );
    }

    const existingEvents = Array.isArray(shipment.events) ? shipment.events : [];
    const hasArrivalEvent = existingEvents.some((e: any) =>
      ['LLEGADA_MEDIO_TRANSPORTE', 'ARRIBO'].includes(String(e.event_type).toUpperCase()),
    );
    const hasEmbarkEvent = existingEvents.some((e: any) =>
      ['EMBARQUE', 'ZARPE'].includes(String(e.event_type).toUpperCase()),
    );
    const hasDischargeEvent = existingEvents.some(
      (e: any) => String(e.event_type).toUpperCase() === 'TERMINO_DESCARGA',
    );

    if ((eventType === 'EMBARQUE' || eventType === 'ZARPE') && hasEmbarkEvent) {
      throw new BadRequestException('El hito de Zarpe / Embarque ya fue registrado en este expediente');
    }
    if (
      (eventType === 'LLEGADA_MEDIO_TRANSPORTE' || eventType === 'ARRIBO') &&
      hasArrivalEvent
    ) {
      throw new BadRequestException('El hito de Llegada (Arribo) ya fue registrado en este expediente');
    }
    if (eventType === 'TERMINO_DESCARGA') {
      if (hasDischargeEvent) {
        throw new BadRequestException('El Término de la Descarga ya fue registrado en este expediente');
      }
      if (
        shipment.status !== ShipmentStatus.ARRIBADO &&
        shipment.status !== ShipmentStatus.EN_DESPACHO &&
        !hasArrivalEvent
      ) {
        throw new BadRequestException(
          'Primero debes confirmar la Llegada del Medio de Transporte (Arribo) antes de registrar el Término de la Descarga',
        );
      }
    }

    if (eventType === 'LLEGADA_MEDIO_TRANSPORTE' && Array.isArray(shipment.documents)) {
      const hasTraDoc = shipment.documents.some((d: any) => d.document_type === 'TRA');
      if (!hasTraDoc && !shipment.transport_doc_number) {
        throw new BadRequestException(
          'Primero registra el N° de B/L o Guía Aérea en Datos de Travesía antes de confirmar el Arribo',
        );
      }
    }

    if (
      ['LLEGADA_MEDIO_TRANSPORTE', 'ARRIBO', 'TERMINO_DESCARGA'].includes(eventType) &&
      shipment.etd_date
    ) {
      const etdDayStart = new Date(new Date(shipment.etd_date).toISOString().slice(0, 10));
      if (eventDate.getTime() < etdDayStart.getTime()) {
        throw new BadRequestException(
          'La fecha de llegada o descarga no puede ser anterior a la fecha de salida (ETD)',
        );
      }
    }

    if (eventType === 'TERMINO_DESCARGA') {
      const arrivalEv = existingEvents.find((e: any) =>
        ['LLEGADA_MEDIO_TRANSPORTE', 'ARRIBO'].includes(String(e.event_type).toUpperCase()),
      );
      if (arrivalEv?.event_timestamp) {
        const arrivalTime = new Date(arrivalEv.event_timestamp).getTime();
        if (eventDate.getTime() < arrivalTime) {
          throw new BadRequestException(
            'La fecha y hora de Término de la Descarga no puede ser anterior a la Llegada (Arribo)',
          );
        }
      }
    }

    const eventValue = dto.event_value?.trim();
    const referenceCode = dto.reference_code?.trim().toUpperCase();

    if (eventType === 'LLEGADA_MEDIO_TRANSPORTE' || eventType === 'TERMINO_DESCARGA') {
      if (!eventValue || eventValue.length < 10 || eventValue.length > 150) {
        throw new BadRequestException(
          'El detalle u observación es obligatorio y debe tener entre 10 y 150 caracteres descriptivos',
        );
      }
      if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(eventValue)) {
        throw new BadRequestException(
          'El detalle u observación debe incluir texto descriptivo válido',
        );
      }
      if (
        !referenceCode ||
        referenceCode.length < 5 ||
        referenceCode.length > 30 ||
        !MANIFEST_REGEX.test(referenceCode)
      ) {
        throw new BadRequestException(
          'El N° de Manifiesto / Referencia es obligatorio (5–30 caracteres alfanuméricos sin espacios, ej. MAN-2026-4581)',
        );
      }
    } else if (referenceCode !== undefined && referenceCode.length > 0) {
      if (
        referenceCode.length < 5 ||
        referenceCode.length > 30 ||
        !MANIFEST_REGEX.test(referenceCode)
      ) {
        throw new BadRequestException(
          'El código de referencia / manifiesto debe tener entre 5 y 30 caracteres alfanuméricos sin espacios',
        );
      }
    }

    const event = await this.shipmentRepository.addEvent({
      shipmentId,
      eventType,
      eventTimestamp: eventDate,
      eventValue,
      referenceCode,
      registeredBy: dto.registered_by || 'OPERADOR_ADUANERO',
    });

    // Sincronizar estado del expediente y orden vinculada según el tipo de hito aduanero
    let orderStageIndex: number | undefined;
    let orderStageName: string | undefined;

    if (eventType === 'ZARPE' || eventType === 'EMBARQUE') {
      if (shipment.status === ShipmentStatus.BORRADOR) {
        await this.shipmentRepository.updateShipmentStatus(
          shipmentId,
          companyId,
          ShipmentStatus.EN_TRANSITO,
        );
      }
      orderStageIndex = 3;
      orderStageName = 'Embarque';
    } else if (
      eventType === 'ARRIBO' ||
      eventType === 'LLEGADA_MEDIO_TRANSPORTE' ||
      eventType === 'TERMINO_DESCARGA'
    ) {
      if (
        shipment.status === ShipmentStatus.BORRADOR ||
        shipment.status === ShipmentStatus.EN_TRANSITO
      ) {
        await this.shipmentRepository.updateShipmentStatus(
          shipmentId,
          companyId,
          ShipmentStatus.ARRIBADO,
        );
      }
      orderStageIndex = eventType === 'TERMINO_DESCARGA' ? 6 : 5;
      orderStageName = eventType === 'TERMINO_DESCARGA' ? 'Almacén Aduanero' : 'Arribo';
    } else if (eventType === 'NUMERACION' || eventType === 'NUMERACION_DAM') {
      if (
        shipment.status === ShipmentStatus.BORRADOR ||
        shipment.status === ShipmentStatus.EN_TRANSITO ||
        shipment.status === ShipmentStatus.ARRIBADO
      ) {
        await this.shipmentRepository.updateShipmentStatus(
          shipmentId,
          companyId,
          ShipmentStatus.EN_DESPACHO,
        );
      }
      orderStageIndex = 7;
      orderStageName = 'DAM';
    } else if (eventType === 'CANAL_ASIGNADO') {
      orderStageIndex = 8;
      orderStageName = 'Canal';
    } else if (eventType === 'PAGO_TRIBUTOS') {
      orderStageIndex = 9;
      orderStageName = 'Tributos';
    } else if (eventType === 'LEVANTE') {
      await this.shipmentRepository.updateShipmentStatus(
        shipmentId,
        companyId,
        ShipmentStatus.CON_LEVANTE,
      );
      orderStageIndex = 10;
      orderStageName = 'Levante';
    } else if (eventType === 'RETIRO_MERCANCIA') {
      orderStageIndex = 11;
      orderStageName = 'Retiro';
    }

    if (orderStageIndex && this.shipmentRepository.syncLinkedOrderFromShipment) {
      const orderSyncPayload: {
        stageIndex: number;
        stageName?: string;
        documentType?: string;
        documentNumber?: string;
        fileName?: string;
        registeredBy?: string;
      } = {
        stageIndex: orderStageIndex,
        stageName: orderStageName,
        registeredBy: dto.registered_by || 'OPERADOR_ADUANERO',
      };
      if (eventType === 'LLEGADA_MEDIO_TRANSPORTE') {
        orderSyncPayload.documentType = 'AVISO_LLEGADA';
        orderSyncPayload.documentNumber =
          referenceCode || `ARR-${shipment.shipment_number || shipmentId}`;
        orderSyncPayload.fileName = `Constancia_Arribo_${shipment.shipment_number || shipmentId}`;
      } else if (eventType === 'TERMINO_DESCARGA') {
        orderSyncPayload.documentType = 'OTRO';
        orderSyncPayload.documentNumber =
          referenceCode || `TARJA-${shipment.shipment_number || shipmentId}`;
        orderSyncPayload.fileName = `Tarja_Descarga_${shipment.shipment_number || shipmentId}`;
      }
      await this.shipmentRepository.syncLinkedOrderFromShipment(
        shipmentId,
        companyId,
        orderSyncPayload,
      );
    }

    return event;
  }
}
