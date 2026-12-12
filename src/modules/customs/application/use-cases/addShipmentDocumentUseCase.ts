import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AddDocumentDto } from '../dto/addDocumentDto';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';

const DOC_NUMBER_REGEX = /^[A-Z0-9]+([-/][A-Z0-9]+)*$/;
const VUCE_DR_REGEX = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;
const ISSUER_REGEX = /^[A-Za-z0-9ÁÉÍÓÚáéíóúÑñ\s.&/-]{3,100}$/;

const DOC_ORDER_STAGE_MAP: Record<
  string,
  { stageIndex: number; stageName: string; orderDocType: string }
> = {
  FAC: { stageIndex: 2, stageName: 'Proforma', orderDocType: 'COMMERCIAL_INVOICE' },
  TRA: { stageIndex: 3, stageName: 'Embarque', orderDocType: 'BL_GUIA_AEREA' },
  BL: { stageIndex: 3, stageName: 'Embarque', orderDocType: 'BL_GUIA_AEREA' },
  SEG: { stageIndex: 4, stageName: 'Tránsito', orderDocType: 'POLIZA_SEGURO' },
  CRO: { stageIndex: 4, stageName: 'Tránsito', orderDocType: 'CERTIFICADO_ORIGEN' },
  AUT: { stageIndex: 5, stageName: 'Arribo', orderDocType: 'OTRO' },
  DR_VUCE: { stageIndex: 5, stageName: 'Arribo', orderDocType: 'OTRO' },
  DAV: { stageIndex: 7, stageName: 'DAM', orderDocType: 'OTRO' },
  PDF: { stageIndex: 7, stageName: 'DAM', orderDocType: 'DAM_DUA' },
  OTR: { stageIndex: 5, stageName: 'Arribo', orderDocType: 'OTRO' },
};

@Injectable()
export class AddShipmentDocumentUseCase {
  constructor(
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository: ICustomsShipmentRepositoryPort,
  ) {}

  async execute(shipmentId: string, dto: AddDocumentDto, companyId: string): Promise<any> {
    const shipment = await this.shipmentRepository.findShipmentById(shipmentId, companyId);
    if (!shipment) {
      throw new NotFoundException(`Expediente con ID '${shipmentId}' no encontrado`);
    }

    if (shipment.status === 'CANCELADO') {
      throw new BadRequestException('No se pueden adjuntar documentos a un expediente cancelado');
    }

    const docType = dto.document_type?.trim().toUpperCase();
    const docNumber = dto.document_number?.trim().toUpperCase();
    const issuerName = dto.issuer_name?.trim();
    const storageUrl = dto.storage_url?.trim();
    const vuceDrNumber = dto.vuce_dr_number?.trim().toUpperCase();

    if (!docNumber || docNumber.length < 4 || docNumber.length > 40 || !DOC_NUMBER_REGEX.test(docNumber)) {
      throw new BadRequestException(
        'El número de documento debe tener entre 4 y 40 caracteres alfanuméricos válidos (sin espacios ni símbolos extraños)',
      );
    }

    if (!issuerName || issuerName.length < 3 || issuerName.length > 100 || !ISSUER_REGEX.test(issuerName)) {
      throw new BadRequestException(
        'El emisor del documento es obligatorio y debe tener entre 3 y 100 caracteres válidos',
      );
    }
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(issuerName)) {
      throw new BadRequestException(
        'El emisor debe incluir un nombre válido (no solo números o símbolos)',
      );
    }

    if (!storageUrl) {
      throw new BadRequestException('Debes adjuntar un archivo válido para el documento');
    }

    const issueDate = new Date(dto.issue_date);
    if (Number.isNaN(issueDate.getTime())) {
      throw new BadRequestException('La fecha de emisión no es válida');
    }
    const maxAllowedFuture = Date.now() + 24 * 60 * 60 * 1000;
    if (issueDate.getTime() > maxAllowedFuture) {
      throw new BadRequestException('La fecha de emisión del documento no puede ser futura');
    }

    if (docType === 'AUT' || docType === 'DR_VUCE') {
      if (
        !vuceDrNumber ||
        vuceDrNumber.length < 6 ||
        vuceDrNumber.length > 40 ||
        !VUCE_DR_REGEX.test(vuceDrNumber)
      ) {
        throw new BadRequestException(
          'Para autorizaciones VUCE (AUT), el N° de Documento Resolutivo debe tener entre 6 y 40 caracteres alfanuméricos sin espacios',
        );
      }
    }

    if (Array.isArray(shipment.documents)) {
      const duplicate = shipment.documents.find(
        (d: any) =>
          String(d.document_type).toUpperCase() === docType &&
          String(d.document_number).trim().toUpperCase() === docNumber,
      );
      if (duplicate) {
        throw new BadRequestException(
          `El documento ${docType} N° '${docNumber}' ya se encuentra adjunto en este expediente`,
        );
      }
    }

    const document = await this.shipmentRepository.addDocument({
      shipmentId,
      documentType: docType,
      documentNumber: docNumber,
      issueDate,
      issuerName,
      storageUrl,
      vuceDrNumber,
    });

    await this.shipmentRepository.addEvent({
      shipmentId,
      eventType: 'DOCUMENTO_ADJUNTO',
      eventTimestamp: new Date(),
      registeredBy: issuerName,
      referenceCode: docNumber,
      eventValue: `Tipo: ${docType} ${vuceDrNumber ? `| VUCE DR: ${vuceDrNumber}` : ''}`,
    });

    const mapped = DOC_ORDER_STAGE_MAP[docType] ?? {
      stageIndex: 5,
      stageName: 'Arribo',
      orderDocType: 'OTRO',
    };

    if (this.shipmentRepository.syncLinkedOrderFromShipment) {
      await this.shipmentRepository.syncLinkedOrderFromShipment(shipmentId, companyId, {
        stageIndex: mapped.stageIndex,
        stageName: mapped.stageName,
        documentType: mapped.orderDocType,
        documentNumber: docNumber,
        fileName: `${mapped.orderDocType}_${docNumber}`,
        storageUrl,
        registeredBy: issuerName,
      });
    }

    return document;
  }
}
