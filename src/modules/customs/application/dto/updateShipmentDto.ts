import { IsDateString, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UpdateShipmentDto {
  @IsOptional()
  @IsString()
  @MinLength(6, { message: 'El N° de B/L o Guía Aérea debe tener al menos 6 caracteres' })
  @MaxLength(40, { message: 'El N° de B/L o Guía Aérea no puede exceder 40 caracteres' })
  @Matches(/^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/, {
    message: 'El N° de B/L o Guía Aérea solo admite letras, números y guiones (sin espacios)',
  })
  bl_number?: string;

  @IsOptional()
  @IsString()
  @MinLength(3, { message: 'La naviera o aerolínea debe tener al menos 3 caracteres' })
  @MaxLength(100, { message: 'La naviera o aerolínea no puede exceder 100 caracteres' })
  issuer_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customs_broker_id?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  destination_customs?: string;

  @IsOptional()
  @IsDateString({}, { message: 'La fecha de salida (ETD) no es válida' })
  etd_date?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'La fecha de arribo (ETA) no es válida' })
  eta_date?: string | null;
}
