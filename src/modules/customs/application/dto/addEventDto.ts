import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class AddEventDto {
  @IsNotEmpty({
    message: 'El tipo de evento es obligatorio (EMBARQUE, LLEGADA_MEDIO_TRANSPORTE, TERMINO_DESCARGA)',
  })
  @IsString()
  @MaxLength(40)
  event_type: string;

  @IsNotEmpty({ message: 'La fecha y hora del evento es obligatoria' })
  event_timestamp: Date;

  @IsOptional()
  @IsString()
  @MaxLength(150, { message: 'El detalle u observación no puede exceder 150 caracteres' })
  event_value?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30, { message: 'El código de referencia o manifiesto no puede exceder 30 caracteres' })
  reference_code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  registered_by?: string;
}
