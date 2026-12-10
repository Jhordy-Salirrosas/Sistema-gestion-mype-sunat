import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';
import { UpdateShipmentDto } from '../dto/updateShipmentDto';

const BL_REGEX = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;
const AWB_STRICT_REGEX = /^\d{3}-\d{8}$/;
const CARRIER_REGEX = /^[A-Za-z0-9ÁÉÍÓÚáéíóúÑñ\s.&/-]{3,100}$/;

const AIRLINE_ONLY_KEYWORDS = [
  'latam',
  'avianca',
  'american airlines',
  'air france',
  'lufthansa',
  'klm',
  'copa airlines',
  'iberia',
  'delta',
  'cargolux',
  'emirates skycargo',
  'qatar airways',
  'fedex express',
];

const MARITIME_ONLY_KEYWORDS = [
  'maersk',
  'hapag',
  'msc',
  'cosco',
  'cma cgm',
  'evergreen',
  'yang ming',
  'zim',
  'oocl',
  'ocean network',
  'hmm',
  'wan hai',
];

const isBrokerJurisdictionCompatible = (
  jurisdiction: string | undefined,
  destinationCustoms: string | undefined,
): boolean => {
  if (!jurisdiction || !destinationCustoms) return true;
  const jur = jurisdiction.toUpperCase();
  if (jur.includes('NACIONAL') || jur.includes('TODAS')) return true;

  if (destinationCustoms === '118') {
    return jur.includes('CALLAO') || jur.includes('LIMA') || jur.includes('MARITIM');
  }
  if (destinationCustoms === '235') {
    return jur.includes('CALLAO') || jur.includes('LIMA') || jur.includes('AERE');
  }
  if (destinationCustoms === '019') {
    return jur.includes('TUMBES');
  }
  if (destinationCustoms === '172') {
    return jur.includes('TACNA');
  }
  return true;
};

@Injectable()
export class UpdateShipmentUseCase {
  constructor(
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository: ICustomsShipmentRepositoryPort,
  ) {}

  async execute(shipmentId: string, dto: UpdateShipmentDto, companyId: string): Promise<any> {
    const shipment = await this.shipmentRepository.findShipmentById(shipmentId, companyId);
    if (!shipment) {
      throw new NotFoundException(`Expediente con ID '${shipmentId}' no encontrado`);
    }

    if (['COSTEADO', 'CERRADO', 'CANCELADO'].includes(shipment.status)) {
      throw new BadRequestException(
        `No es posible editar datos de travesía en un expediente en estado '${shipment.status}'`,
      );
    }

    const blNumber = dto.bl_number?.trim().toUpperCase();
    const issuerName = dto.issuer_name?.trim();
    const destinationCustoms = dto.destination_customs?.trim();
    const normalizedBrokerId =
      dto.customs_broker_id === undefined
        ? undefined
        : dto.customs_broker_id
          ? dto.customs_broker_id.trim() || null
          : null;

    if (
      !blNumber &&
      issuerName === undefined &&
      destinationCustoms === undefined &&
      normalizedBrokerId === undefined &&
      dto.etd_date === undefined &&
      dto.eta_date === undefined
    ) {
      throw new BadRequestException('Debes completar al menos un dato de travesía para guardar');
    }

    const existingBlDoc = Array.isArray(shipment.documents)
      ? shipment.documents.find((d: any) => d.document_type === 'TRA')
      : null;
    const isArrivedOrLater = ['ARRIBADO', 'EN_DESPACHO'].includes(shipment.status);

    if (isArrivedOrLater) {
      if (
        blNumber &&
        existingBlDoc?.document_number &&
        blNumber !== String(existingBlDoc.document_number).trim().toUpperCase()
      ) {
        throw new BadRequestException(
          'No se puede modificar el documento de transporte (B/L o AWB) cuando el expediente ya arribó',
        );
      }
      if (
        issuerName &&
        existingBlDoc?.issuer_name &&
        issuerName.toLowerCase() !== String(existingBlDoc.issuer_name).trim().toLowerCase()
      ) {
        throw new BadRequestException(
          'No se puede modificar la naviera o aerolínea emisora cuando el expediente ya arribó',
        );
      }
      if (dto.etd_date !== undefined && shipment.etd_date) {
        const currentEtd = new Date(shipment.etd_date).toISOString().slice(0, 10);
        const incomingEtd = dto.etd_date ? new Date(dto.etd_date).toISOString().slice(0, 10) : null;
        if (incomingEtd !== currentEtd) {
          throw new BadRequestException(
            'No se puede modificar la fecha de salida (ETD) cuando el expediente ya arribó',
          );
        }
      }
    }

    const effectiveCustoms = destinationCustoms || shipment.destination_customs;

    if (destinationCustoms) {
      if (shipment.transport_mode === 'MARITIMO' && destinationCustoms === '235') {
        throw new BadRequestException(
          'La aduana 235 (Aérea del Callao) no corresponde a un embarque con vía MARÍTIMO',
        );
      }
      if (shipment.transport_mode === 'AEREO' && destinationCustoms === '118') {
        throw new BadRequestException(
          'La aduana 118 (Marítima del Callao) no corresponde a un embarque con vía AÉREO',
        );
      }
    }

    if (normalizedBrokerId && this.shipmentRepository.findBrokerById) {
      const broker = await this.shipmentRepository.findBrokerById(normalizedBrokerId);
      if (!broker) {
        throw new BadRequestException(
          'El Agente de Aduanas seleccionado no existe en el catálogo SUNAT',
        );
      }
      if (!broker.mandate_active) {
        throw new BadRequestException(
          `El Agente de Aduanas '${broker.business_name}' no tiene mandato electrónico activo`,
        );
      }
      if (!isBrokerJurisdictionCompatible(broker.jurisdiction, effectiveCustoms)) {
        throw new BadRequestException(
          `El agente '${broker.business_name}' (${broker.jurisdiction}) no tiene jurisdicción compatible con la Aduana ${effectiveCustoms}`,
        );
      }
    }

    if (blNumber !== undefined && blNumber.length > 0) {
      if (/\s/.test(blNumber)) {
        throw new BadRequestException('El N° de B/L o Guía Aérea no puede contener espacios');
      }
      if (blNumber.length < 6 || blNumber.length > 40 || !BL_REGEX.test(blNumber)) {
        throw new BadRequestException(
          'El N° de B/L o Guía Aérea debe tener entre 6 y 40 caracteres alfanuméricos válidos (sin espacios, ej. COSU6349123450 o 074-12345678)',
        );
      }
      if (shipment.transport_mode === 'MARITIMO') {
        if (!/[A-Z]/.test(blNumber) || AWB_STRICT_REGEX.test(blNumber)) {
          throw new BadRequestException(
            'En embarques marítimos, el N° de B/L debe incluir el código alfabético de la naviera (no formato AWB aéreo)',
          );
        }
      } else if (shipment.transport_mode === 'AEREO') {
        if (!AWB_STRICT_REGEX.test(blNumber) && blNumber.length < 8) {
          throw new BadRequestException(
            'En embarques aéreos, la Guía Aérea (AWB) debe tener formato XXX-XXXXXXXX o mínimo 8 caracteres',
          );
        }
      }
      if (!issuerName) {
        throw new BadRequestException(
          'Debes indicar la Naviera o Aerolínea emisora cuando registras un documento de embarque',
        );
      }

      if (this.shipmentRepository.findDuplicateBlNumber) {
        const duplicateShipment = await this.shipmentRepository.findDuplicateBlNumber(
          blNumber,
          shipmentId,
          companyId,
        );
        if (duplicateShipment) {
          throw new BadRequestException(
            `El N° de documento '${blNumber}' ya está registrado en el expediente ${duplicateShipment}`,
          );
        }
      }
    }

    if (issuerName !== undefined && issuerName.length > 0) {
      if (issuerName.length < 3 || issuerName.length > 100 || !CARRIER_REGEX.test(issuerName)) {
        throw new BadRequestException(
          'La Naviera o Aerolínea debe tener entre 3 y 100 caracteres válidos',
        );
      }
      if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(issuerName)) {
        throw new BadRequestException(
          'La Naviera o Aerolínea emisora debe incluir un nombre válido (no solo números o símbolos)',
        );
      }
      const lowerIssuer = issuerName.toLowerCase();
      if (
        shipment.transport_mode === 'MARITIMO' &&
        AIRLINE_ONLY_KEYWORDS.some((kw) => lowerIssuer.includes(kw))
      ) {
        throw new BadRequestException(
          `'${issuerName}' corresponde a una aerolínea y no es válida para un embarque MARÍTIMO`,
        );
      }
      if (
        shipment.transport_mode === 'AEREO' &&
        MARITIME_ONLY_KEYWORDS.some((kw) => lowerIssuer.includes(kw))
      ) {
        throw new BadRequestException(
          `'${issuerName}' corresponde a una naviera marítima y no es válida para un embarque AÉREO`,
        );
      }
    }

    const etd =
      dto.etd_date !== undefined ? (dto.etd_date ? new Date(dto.etd_date) : null) : undefined;
    const eta =
      dto.eta_date !== undefined ? (dto.eta_date ? new Date(dto.eta_date) : null) : undefined;

    if ((etd && Number.isNaN(etd.getTime())) || (eta && Number.isNaN(eta.getTime()))) {
      throw new BadRequestException('Las fechas de travesía (ETD / ETA) no tienen un formato válido');
    }

    const effectiveEtd =
      etd !== undefined ? etd : shipment.etd_date ? new Date(shipment.etd_date) : null;
    const effectiveEta =
      eta !== undefined ? eta : shipment.eta_date ? new Date(shipment.eta_date) : null;

    if (blNumber && (!effectiveEtd || !effectiveEta)) {
      throw new BadRequestException(
        'Al registrar el documento de transporte debes indicar tanto la Fecha de Salida (ETD) como el Arribo Estimado (ETA)',
      );
    }

    if (effectiveEtd && effectiveEta && effectiveEta.getTime() < effectiveEtd.getTime()) {
      throw new BadRequestException(
        'La fecha estimada de arribo (ETA) no puede ser anterior a la salida (ETD)',
      );
    }

    const orderIssueRaw = Array.isArray(shipment.orders) ? shipment.orders[0]?.issue_date : null;
    if (effectiveEtd && orderIssueRaw) {
      const orderIssue = new Date(orderIssueRaw);
      const oneYearBeforeOrder = new Date(orderIssue.getTime() - 365 * 24 * 60 * 60 * 1000);
      if (effectiveEtd.getTime() < oneYearBeforeOrder.getTime()) {
        throw new BadRequestException(
          'La fecha de salida (ETD) no es coherente con la fecha de emisión de la orden de importación',
        );
      }
    }

    const updated = this.shipmentRepository.updateShipmentDetails
      ? await this.shipmentRepository.updateShipmentDetails(shipmentId, companyId, {
          customsBrokerId: normalizedBrokerId,
          destinationCustoms,
          etdDate: etd,
          etaDate: eta,
          blNumber: blNumber || undefined,
          issuerName: issuerName || undefined,
        })
      : shipment;

    if (blNumber && this.shipmentRepository.syncLinkedOrderFromShipment) {
      await this.shipmentRepository.syncLinkedOrderFromShipment(shipmentId, companyId, {
        stageIndex: 3,
        stageName: 'Embarque',
        documentType: 'BL_GUIA_AEREA',
        documentNumber: blNumber,
      });
    }

    return updated;
  }
}
