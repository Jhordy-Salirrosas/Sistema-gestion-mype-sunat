import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export const ALLOWED_PROFORMA_DOCUMENT_MIMES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const MAX_PROFORMA_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const PROFORMA_DOCUMENT_DATA_URL_REGEX =
  /^data:(application\/pdf|image\/(png|jpeg|webp));base64,[A-Za-z0-9+/=]+$/;

export class QuotationItemInputDto {
  @IsOptional()
  @IsString()
  productId?: string;

  @IsOptional()
  @IsString()
  sku?: string;

  @IsString()
  @IsNotEmpty({ message: 'La descripción comercial del producto es obligatoria.' })
  @Matches(/\S/, { message: 'La descripción comercial no puede estar vacía.' })
  description!: string;

  @IsNumber(
    { maxDecimalPlaces: 4 },
    { message: 'La cantidad solicitada debe ser un número válido (máx. 4 decimales).' },
  )
  @Min(0.0001, { message: 'La cantidad solicitada debe ser mayor a 0.' })
  @Max(9999999, { message: 'La cantidad solicitada no puede superar 9,999,999.' })
  quantity!: number;

  @IsNumber(
    { maxDecimalPlaces: 4 },
    { message: 'El precio FOB objetivo es obligatorio y admite máximo 4 decimales.' },
  )
  @Min(0.01, { message: 'El precio FOB objetivo debe ser mayor a 0.' })
  @Max(9999999.99, { message: 'El precio FOB objetivo no puede superar 9,999,999.99.' })
  targetPrice!: number;

  @IsOptional()
  @IsString()
  unitCode?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(\s*|\d{4}\.?\d{2}\.?\d{2}\.?\d{2})$/, {
    message: 'La partida arancelaria debe tener 10 dígitos numéricos (ej. 3208100000 o 3208.10.00.00).',
  })
  hsCode?: string;
}

export class CreateImportQuotationDto {
  @IsString()
  @IsNotEmpty({ message: 'El título del requerimiento es obligatorio.' })
  @Matches(/\S/, { message: 'El título del requerimiento no puede estar vacío.' })
  @MaxLength(100, { message: 'El título del requerimiento no puede superar los 100 caracteres.' })
  title!: string;

  @IsString()
  @IsNotEmpty({ message: 'El Incoterm objetivo es obligatorio.' })
  @Matches(/\S/, { message: 'El Incoterm objetivo es obligatorio.' })
  targetIncoterm!: string;

  @IsString()
  @IsNotEmpty({ message: 'La moneda objetivo es obligatoria.' })
  @Matches(/\S/, { message: 'La moneda objetivo es obligatoria.' })
  targetCurrency!: string;

  @IsString()
  @IsNotEmpty({ message: 'Las notas y especificaciones técnicas son obligatorias.' })
  @Matches(/\S/, { message: 'Las notas y especificaciones técnicas no pueden estar vacías.' })
  @MaxLength(150, { message: 'Las notas y especificaciones técnicas no pueden superar los 150 caracteres.' })
  notes!: string;

  @IsArray({ message: 'Debe incluir la lista de productos a cotizar.' })
  @ArrayMinSize(1, { message: 'Debe incluir al menos un producto a cotizar.' })
  @ValidateNested({ each: true })
  @Type(() => QuotationItemInputDto)
  items!: QuotationItemInputDto[];
}

export class UpdateImportQuotationDto {
  @IsOptional()
  @IsString()
  @MaxLength(100, { message: 'El título del requerimiento no puede superar los 100 caracteres.' })
  title?: string;

  @IsOptional()
  @IsString()
  targetIncoterm?: string;

  @IsOptional()
  @IsString()
  targetCurrency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150, { message: 'Las notas y especificaciones técnicas no pueden superar los 150 caracteres.' })
  notes?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuotationItemInputDto)
  items?: QuotationItemInputDto[];
}

export class ProformaItemDto {
  @IsOptional()
  @IsString()
  productId?: string;

  @IsOptional()
  @IsString()
  sku?: string;

  @IsString()
  @IsNotEmpty()
  description!: string;

  @IsNumber(
    { maxDecimalPlaces: 4 },
    { message: 'La cantidad debe ser un número válido (máx. 4 decimales).' },
  )
  @Min(0.0001, { message: 'La cantidad del ítem debe ser mayor a 0.' })
  @Max(9999999, { message: 'La cantidad del ítem no puede superar 9,999,999.' })
  quantity!: number;

  @IsNumber(
    { maxDecimalPlaces: 4 },
    { message: 'El precio unitario ofertado admite máximo 4 decimales.' },
  )
  @Min(0.01, { message: 'El precio unitario ofertado debe ser mayor a 0.' })
  @Max(9999999.99, { message: 'El precio unitario ofertado no puede superar 9,999,999.99.' })
  unitPrice!: number;

  @IsOptional()
  @IsString()
  unitCode?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(\s*|\d{4}\.?\d{2}\.?\d{2}\.?\d{2})$/, {
    message: 'La partida arancelaria debe tener 10 dígitos numéricos (ej. 3208100000 o 3208.10.00.00).',
  })
  hsCode?: string;
}

export class AddProformaDto {
  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsString()
  @IsNotEmpty()
  supplierName!: string;

  @IsOptional()
  @IsString()
  supplierCountry?: string;

  @IsString()
  @IsNotEmpty({ message: 'El número de proforma es obligatorio.' })
  @MinLength(3, { message: 'El número de proforma debe tener al menos 3 caracteres.' })
  @MaxLength(40, { message: 'El número de proforma no puede superar los 40 caracteres.' })
  @Matches(/^[A-Za-z0-9\-\/]+$/, {
    message: 'El número de proforma solo permite letras, números, guiones y "/".',
  })
  proformaNumber!: string;

  @IsString()
  @IsNotEmpty({ message: 'El Incoterm ofertado es obligatorio.' })
  incoterm!: string;

  @IsString()
  @IsNotEmpty({ message: 'El puerto de origen es obligatorio.' })
  @Matches(/\S/, { message: 'El puerto de origen no puede estar vacío.' })
  @MaxLength(80, { message: 'El puerto de origen no puede superar los 80 caracteres.' })
  originPort!: string;

  @IsString()
  @IsNotEmpty({ message: 'La moneda es obligatoria.' })
  currencyCode!: string;

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El total FOB ofertado debe tener máximo 2 decimales.' },
  )
  @Min(0.01, { message: 'El total FOB ofertado debe ser mayor a 0.' })
  @Max(999999999.99, { message: 'El total FOB ofertado no puede superar 999,999,999.99.' })
  totalFob!: number;

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El flete estimado debe tener máximo 2 decimales.' },
  )
  @Min(0, { message: 'El flete estimado no puede ser negativo.' })
  @Max(99999999.99, { message: 'El flete estimado no puede superar 99,999,999.99.' })
  estimatedFreight!: number;

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El seguro estimado debe tener máximo 2 decimales.' },
  )
  @Min(0, { message: 'El seguro estimado no puede ser negativo.' })
  @Max(99999999.99, { message: 'El seguro estimado no puede superar 99,999,999.99.' })
  estimatedInsurance!: number;

  @IsInt({ message: 'El plazo de entrega debe ser un número entero de días.' })
  @Min(1, { message: 'El plazo de entrega mínimo es 1 día.' })
  @Max(365, { message: 'El plazo de entrega máximo es 365 días.' })
  leadTimeDays!: number;

  @IsString()
  @IsNotEmpty({ message: 'Las condiciones de pago son obligatorias.' })
  @MinLength(3, { message: 'Las condiciones de pago deben tener al menos 3 caracteres.' })
  @MaxLength(120, { message: 'Las condiciones de pago no pueden superar los 120 caracteres.' })
  paymentTerms!: string;

  @IsOptional()
  @IsDateString()
  validityDate?: string;

  @IsString()
  @IsNotEmpty({ message: 'Las notas de negociación son obligatorias.' })
  @Matches(/\S/, { message: 'Las notas de negociación no pueden estar vacías.' })
  @MaxLength(150, { message: 'Las notas y especificaciones técnicas no pueden superar los 150 caracteres.' })
  notes!: string;

  @IsString({ message: 'El nombre del documento de cotización es obligatorio.' })
  @IsNotEmpty({ message: 'El documento adjunto de la oferta es obligatorio.' })
  @MaxLength(180, { message: 'El nombre del documento no puede superar los 180 caracteres.' })
  documentName!: string;

  @IsString()
  @IsIn(ALLOWED_PROFORMA_DOCUMENT_MIMES, {
    message: 'El documento de proforma debe ser PDF o imagen (PNG, JPG, WEBP).',
  })
  documentMimeType!: string;

  @IsInt({ message: 'El tamaño del documento es obligatorio.' })
  @Min(1, { message: 'El documento adjunto no puede estar vacío.' })
  @Max(MAX_PROFORMA_DOCUMENT_BYTES, { message: 'El documento adjunto no puede superar los 5 MB.' })
  documentSizeBytes!: number;

  @IsString({ message: 'El contenido del documento de cotización es obligatorio.' })
  @Matches(PROFORMA_DOCUMENT_DATA_URL_REGEX, {
    message: 'El archivo adjunto debe codificarse en PDF o imagen válida (Base64).',
  })
  documentData!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'La proforma debe incluir al menos un ítem.' })
  @ValidateNested({ each: true })
  @Type(() => ProformaItemDto)
  items!: ProformaItemDto[];
}

export class UpdateProformaDto {
  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  supplierName?: string;

  @IsOptional()
  @IsString()
  supplierCountry?: string;

  @IsOptional()
  @IsString()
  @MinLength(3, { message: 'El número de proforma debe tener al menos 3 caracteres.' })
  @MaxLength(40, { message: 'El número de proforma no puede superar los 40 caracteres.' })
  @Matches(/^[A-Za-z0-9\-\/]+$/, {
    message: 'El número de proforma solo permite letras, números, guiones y "/".',
  })
  proformaNumber?: string;

  @IsOptional()
  @IsString()
  incoterm?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'El puerto de origen no puede superar los 80 caracteres.' })
  originPort?: string;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999.99)
  totalFob?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  estimatedFreight?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  estimatedInsurance?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  leadTimeDays?: number;

  @IsOptional()
  @IsString()
  @MinLength(3, { message: 'Las condiciones de pago deben tener al menos 3 caracteres.' })
  @MaxLength(120, { message: 'Las condiciones de pago no pueden superar los 120 caracteres.' })
  paymentTerms?: string;

  @IsOptional()
  @IsDateString()
  validityDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150, { message: 'Las notas y especificaciones técnicas no pueden superar los 150 caracteres.' })
  notes?: string;

  @IsOptional()
  @IsString()
  rejectionReason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  documentName?: string;

  @IsOptional()
  @IsString()
  @IsIn(ALLOWED_PROFORMA_DOCUMENT_MIMES, {
    message: 'El documento de proforma debe ser PDF o imagen (PNG, JPG, WEBP).',
  })
  documentMimeType?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_PROFORMA_DOCUMENT_BYTES)
  documentSizeBytes?: number;

  @IsOptional()
  @IsString()
  @Matches(PROFORMA_DOCUMENT_DATA_URL_REGEX, {
    message: 'El archivo adjunto debe codificarse en PDF o imagen válida (Base64).',
  })
  documentData?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'La proforma debe incluir al menos un ítem.' })
  @ValidateNested({ each: true })
  @Type(() => ProformaItemDto)
  items?: ProformaItemDto[];
}

export class AwardProformaDto {
  @IsString()
  @IsNotEmpty({ message: 'El motivo de elección es obligatorio.' })
  @Matches(/\S/, { message: 'El motivo de elección no puede estar vacío.' })
  @MaxLength(250, { message: 'El motivo de elección no puede superar los 250 caracteres.' })
  reason!: string;
}
