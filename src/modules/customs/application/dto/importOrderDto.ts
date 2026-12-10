import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateImportOrderItemDto {
  @IsString()
  @IsOptional()
  productCode?: string;

  @IsString()
  @IsNotEmpty({ message: 'La descripción del producto es obligatoria.' })
  description!: string;

  @IsString()
  @IsOptional()
  @Matches(/^(\s*|\d{4}\.?\d{2}\.?\d{2}\.?\d{2})$/, {
    message: 'La partida arancelaria (SPN) debe tener 10 dígitos numéricos (ej. 3208100000).',
  })
  hsCode?: string;

  @IsNumber()
  @Min(0.0001, { message: 'La cantidad debe ser mayor a 0.' })
  @Max(9999999, { message: 'La cantidad no puede superar 9,999,999.' })
  quantity!: number;

  @IsNumber()
  @Min(0, { message: 'El precio unitario FOB no puede ser negativo.' })
  @Max(9999999.99, { message: 'El precio unitario FOB no puede superar 9,999,999.99.' })
  unitPriceFob!: number;

  @IsString()
  @IsOptional()
  unitCode?: string;
}

export class CreateImportOrderDto {
  @IsString()
  @IsOptional()
  @Matches(/^(\s*|[A-Za-z0-9\-\/]{3,30})$/, {
    message: 'El N° OC manual debe tener entre 3 y 30 caracteres (letras, números, "-" o "/").',
  })
  orderNumber?: string;

  @IsString()
  @IsNotEmpty({ message: 'El nombre del proveedor del exterior es obligatorio.' })
  @Matches(/\S/, { message: 'El nombre del proveedor del exterior es obligatorio.' })
  @MinLength(3, { message: 'La razón social del proveedor debe tener al menos 3 caracteres.' })
  @MaxLength(120, { message: 'La razón social del proveedor no puede superar los 120 caracteres.' })
  supplierName!: string;

  @IsString()
  @IsOptional()
  @Length(2, 3, { message: 'El código de país debe tener 2 o 3 caracteres.' })
  @Matches(/^(?!PE$).*$/i, {
    message: 'El país de origen del proveedor extranjero debe ser distinto a Perú (PE).',
  })
  supplierCountry?: string; // Default: CN

  @IsString()
  @IsOptional()
  @Matches(/^(\s*|[A-Za-z0-9\-]{5,30})$/, {
    message: 'El Tax ID / TIN exterior debe tener entre 5 y 30 caracteres alfanuméricos o guiones.',
  })
  supplierTaxId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200, { message: 'El domicilio del proveedor no puede superar los 200 caracteres.' })
  supplierAddress?: string;

  @IsString()
  @IsOptional()
  @IsIn(['FABRICANTE', 'DISTRIBUIDOR', 'COMERCIANTE', 'BROKER'], {
    message: 'Condición de proveedor inválida (Casilla 3.2 SUNAT).',
  })
  supplierCondition?: string; // FABRICANTE, DISTRIBUIDOR, COMERCIANTE, BROKER

  @IsBoolean()
  @IsOptional()
  isRelated?: boolean; // Art. 24 OMC / Decisión 571 SUNAT

  @IsString()
  @IsOptional()
  @MaxLength(120, { message: 'El email comercial no puede superar los 120 caracteres.' })
  @Matches(/^(\s*|[^\s@]+@[^\s@]+\.[^\s@]+)$/, {
    message: 'El email de contacto comercial no tiene un formato válido.',
  })
  supplierEmail?: string;

  @IsString()
  @IsOptional()
  @Matches(/^(\s*|[+\d\s\-()]{7,25})$/, {
    message: 'El teléfono / WhatsApp debe tener entre 7 y 25 caracteres válidos.',
  })
  supplierPhone?: string;

  @IsString()
  @IsOptional()
  supplierId?: string;

  @IsString()
  @IsOptional()
  incoterm?: string; // Default: FOB

  @IsString()
  @IsOptional()
  currencyCode?: string; // Default: USD

  @IsString()
  @IsOptional()
  issueDate?: string;

  @IsString()
  @IsOptional()
  expectedArrivalDate?: string;

  @IsString()
  @IsOptional()
  @MaxLength(80, { message: 'El puerto de origen no puede superar los 80 caracteres.' })
  portOfOrigin?: string;

  @IsString()
  @IsOptional()
  @MaxLength(80, { message: 'El puerto de destino no puede superar los 80 caracteres.' })
  portOfDestination?: string; // Default: CALLAO

  @IsString()
  @IsOptional()
  @IsIn(['MARITIMO', 'AEREO', 'TERRESTRE'], {
    message: 'El medio de transporte debe ser MARITIMO, AEREO o TERRESTRE.',
  })
  transportMode?: string; // Default: MARITIMO

  @IsNumber()
  @Min(0)
  @Max(99999999.99)
  @IsOptional()
  estimatedFreight?: number;

  @IsNumber()
  @Min(0)
  @Max(99999999.99)
  @IsOptional()
  estimatedInsurance?: number;

  @IsString()
  @IsOptional()
  quotationId?: string;

  @IsString()
  @IsOptional()
  @Matches(/^(\s*|[A-Za-z0-9\-\/]{3,40})$/, {
    message: 'El N° Proforma debe tener entre 3 y 40 caracteres (letras, números, "-" o "/").',
  })
  proformaNumber?: string;

  @IsString()
  @IsOptional()
  @MaxLength(8_000_000, { message: 'El documento adjunto excede el tamaño máximo permitido.' })
  documentUrl?: string;

  @IsString()
  @IsOptional()
  @MaxLength(180, { message: 'El nombre de archivo no puede superar los 180 caracteres.' })
  documentFileName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(300, { message: 'Las observaciones no pueden superar los 300 caracteres.' })
  notes?: string;

  @IsString()
  @IsOptional()
  responsible?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Debe incluir al menos un ítem en la orden de importación.' })
  @ValidateNested({ each: true })
  @Type(() => CreateImportOrderItemDto)
  items!: CreateImportOrderItemDto[];
}

export class AdvanceStageDto {
  @IsNumber()
  @Min(0)
  nextStageIndex!: number;

  @IsString()
  @IsNotEmpty({ message: 'El nombre de la etapa es obligatorio.' })
  stageName!: string;

  @IsString()
  @IsNotEmpty({ message: 'El usuario responsable es obligatorio.' })
  userName!: string;

  @IsString()
  @IsOptional()
  evidenceNotes?: string;

  @IsString()
  @IsOptional()
  documentUrl?: string;

  @IsString()
  @IsOptional()
  documentType?: string;

  @IsString()
  @IsOptional()
  documentNumber?: string;

  @IsString()
  @IsOptional()
  fileName?: string;

  @IsString()
  @IsOptional()
  fileHash?: string;
}

export class AddOrderDocumentDto {
  @IsNumber()
  @Min(0, { message: 'El índice de etapa debe estar entre 0 y 13.' })
  @Max(13, { message: 'El índice de etapa debe estar entre 0 y 13.' })
  stageIndex!: number;

  @IsString()
  @IsNotEmpty({ message: 'El nombre de la etapa es obligatorio.' })
  @MaxLength(80)
  stageName!: string;

  @IsString()
  @IsNotEmpty({ message: 'El tipo de documento es obligatorio.' })
  @MaxLength(40)
  documentType!: string;

  @IsString()
  @IsNotEmpty({ message: 'El número de comprobante/documento es obligatorio.' })
  @Matches(/^[A-Za-z0-9\-_.\/]{3,60}$/, {
    message: 'El N° de comprobante debe tener entre 3 y 60 caracteres válidos (letras, números, -, _, . o /).',
  })
  documentNumber!: string;

  @IsString()
  @IsNotEmpty({ message: 'El nombre de archivo es obligatorio.' })
  @MaxLength(180)
  fileName!: string;

  @IsString()
  @IsNotEmpty({ message: 'El archivo o URL de almacenamiento es obligatorio.' })
  @MaxLength(15_000_000, { message: 'El archivo adjunto excede el límite permitido.' })
  storageUrl!: string;

  @IsString()
  @IsOptional()
  fileHash?: string;

  @IsNumber()
  @IsOptional()
  fileSizeBytes?: number;

  @IsString()
  @IsOptional()
  mimeType?: string;

  @IsBoolean()
  @IsOptional()
  isMandatory?: boolean;

  @IsString()
  @IsOptional()
  uploadedBy?: string;
}

export class GenerateShipmentFromOrderDto {
  @IsString()
  @IsOptional()
  customsBrokerId?: string;

  @IsString()
  @IsOptional()
  originCountryCode?: string;

  @IsString()
  @IsOptional()
  destinationCustoms?: string; // '118' Callao, '370' Chancay

  @IsString()
  @IsOptional()
  etdDate?: string;

  @IsString()
  @IsOptional()
  etaDate?: string;
}

export interface StageRequirement {
  stageIndex: number;
  stageName: string;
  mandatoryDocType: string;
  mandatoryDocLabel: string;
  description: string;
  allowedDocTypes: string[];
}

export const STAGE_CHECKLIST: StageRequirement[] = [
  { stageIndex: 0, stageName: 'Solicitud', mandatoryDocType: 'SOLICITUD', mandatoryDocLabel: 'Requerimiento Interno', description: 'Requerimiento de compra o solicitud aprobada', allowedDocTypes: ['SOLICITUD', 'OTRO'] },
  { stageIndex: 1, stageName: 'Aprobación / OC', mandatoryDocType: 'ORDEN_COMPRA', mandatoryDocLabel: 'Orden de Compra Internacional', description: 'Orden de compra oficial firmada y emitida al proveedor', allowedDocTypes: ['ORDEN_COMPRA', 'OTRO'] },
  { stageIndex: 2, stageName: 'Proforma', mandatoryDocType: 'PROFORMA', mandatoryDocLabel: 'Factura Proforma / Commercial Invoice', description: 'Factura proforma o comercial emitida por el proveedor del exterior', allowedDocTypes: ['PROFORMA', 'FACTURA_COMERCIAL', 'OTRO'] },
  { stageIndex: 3, stageName: 'Embarque', mandatoryDocType: 'BL_GUIA_AEREA', mandatoryDocLabel: 'B/L (Bill of Lading) o Guía Aérea', description: 'Conocimiento de embarque marítimo o guía aérea AWB', allowedDocTypes: ['BL_GUIA_AEREA', 'FACTURA_COMERCIAL', 'CERTIFICADO_ORIGEN', 'OTRO'] },
  { stageIndex: 4, stageName: 'Tránsito', mandatoryDocType: 'POLIZA_SEGURO', mandatoryDocLabel: 'Póliza de Seguro / Packing List', description: 'Póliza de seguro internacional y/o lista de empaque', allowedDocTypes: ['POLIZA_SEGURO', 'PACKING_LIST', 'CERTIFICADO_ORIGEN', 'OTRO'] },
  { stageIndex: 5, stageName: 'Arribo', mandatoryDocType: 'AVISO_LLEGADA', mandatoryDocLabel: 'Aviso de Llegada / Volante', description: 'Aviso de llegada a puerto o terminal del transportista', allowedDocTypes: ['AVISO_LLEGADA', 'OTRO'] },
  { stageIndex: 6, stageName: 'Almacén Aduanero', mandatoryDocType: 'INGRESO_ALMACEN', mandatoryDocLabel: 'Tarja / Ingreso a Depósito Temporal', description: 'Constancia de ingreso a almacén temporal / terminal', allowedDocTypes: ['INGRESO_ALMACEN', 'OTRO'] },
  { stageIndex: 7, stageName: 'DAM', mandatoryDocType: 'DAM_DUA', mandatoryDocLabel: 'Declaración Aduanera (DAM / DUA 10)', description: 'Numeración oficial de la DAM ante SUNAT', allowedDocTypes: ['DAM_DUA', 'OTRO'] },
  { stageIndex: 8, stageName: 'Canal', mandatoryDocType: 'ASIGNACION_CANAL', mandatoryDocLabel: 'Control Concurrente SUNAT (Canal)', description: 'Asignación de canal verde, naranja o rojo', allowedDocTypes: ['ASIGNACION_CANAL', 'OTRO'] },
  { stageIndex: 9, stageName: 'Tributos', mandatoryDocType: 'LIQUIDACION_TRIBUTOS', mandatoryDocLabel: 'Constancia de Pago de Tributos (CDA)', description: 'Liquidación de cobranza y comprobante bancario', allowedDocTypes: ['LIQUIDACION_TRIBUTOS', 'OTRO'] },
  { stageIndex: 10, stageName: 'Levante', mandatoryDocType: 'LEVANTE_AUTORIZADO', mandatoryDocLabel: 'Levante Autorizado SUNAT', description: 'Constancia oficial de levante autorizado de mercancías', allowedDocTypes: ['LEVANTE_AUTORIZADO', 'OTRO'] },
  { stageIndex: 11, stageName: 'Retiro', mandatoryDocType: 'GUIA_RETIRO', mandatoryDocLabel: 'Guía de Remisión / Pase de Salida', description: 'Pase de salida de almacén y guía de remisión', allowedDocTypes: ['GUIA_RETIRO', 'OTRO'] },
  { stageIndex: 12, stageName: 'Recepción', mandatoryDocType: 'ACTA_RECEPCION', mandatoryDocLabel: 'Acta de Recepción de Mercancías', description: 'Conformidad física e informe de discrepancias en almacén', allowedDocTypes: ['ACTA_RECEPCION', 'OTRO'] },
  { stageIndex: 13, stageName: 'Costeo', mandatoryDocType: 'HOJA_COSTEO', mandatoryDocLabel: 'Liquidación Landed Cost (NIC 2)', description: 'Hoja de costeo unitario final e ingreso a Kardex Op. 18', allowedDocTypes: ['HOJA_COSTEO', 'OTRO'] },
];
