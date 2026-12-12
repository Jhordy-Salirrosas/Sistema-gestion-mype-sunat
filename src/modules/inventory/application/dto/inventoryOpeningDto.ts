import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';

export class OpeningItemDto {
  @IsString()
  @IsNotEmpty()
  sku!: string;

  @IsNumber()
  @Min(0.0001)
  quantity!: number;

  @IsNumber()
  @Min(0)
  unitCost!: number;
}

export class CreateOpeningDto {
  @IsOptional()
  @IsDateString({}, { message: 'La fecha de apertura debe tener formato válido (YYYY-MM-DD).' })
  openingDate?: string;

  @IsOptional()
  @IsString()
  warehouseCode?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'El período contable debe tener formato YYYY-MM.',
  })
  period?: string;

  @IsOptional()
  @IsString()
  documentTypeCode?: string;

  @IsOptional()
  @IsString()
  documentSerial?: string;

  @IsOptional()
  @IsString()
  documentNumber?: string;

  @IsOptional()
  @IsIn(['APORTE_CAPITAL', 'LIQUIDACION_QUIEBRA', 'EJERCICIO_ANTERIOR', 'REGULARIZACION'], {
    message: 'Motivo de apertura no válido.',
  })
  openingReason?: string;

  @IsOptional()
  @IsBoolean()
  generateAccountingEntry?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OpeningItemDto)
  items!: OpeningItemDto[];
}
