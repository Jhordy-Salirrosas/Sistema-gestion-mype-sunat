import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class AssignDeclarationChannelDto {
  @IsOptional()
  @IsString()
  @IsIn(['VERDE', 'NARANJA', 'ROJO', 'AUTO'], {
    message: 'El canal SUNAT debe ser VERDE, NARANJA, ROJO o AUTO.',
  })
  channel?: 'VERDE' | 'NARANJA' | 'ROJO' | 'AUTO';

  @IsOptional()
  @IsString()
  @MaxLength(250, { message: 'La observación no puede superar 250 caracteres.' })
  notes?: string;
}

export class GrantDeclarationReleaseDto {
  @IsOptional()
  @IsString()
  @MaxLength(250, { message: 'La observación de revisión no puede superar 250 caracteres.' })
  inspection_notes?: string;
}
