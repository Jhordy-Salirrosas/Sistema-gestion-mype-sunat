import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class AddDocumentDto {
  @IsNotEmpty({ message: 'El tipo de documento es obligatorio (FAC, TRA, SEG, CRO, AUT, DAV)' })
  @IsString()
  @MaxLength(30)
  document_type: string;

  @IsNotEmpty({ message: 'El número de documento es obligatorio' })
  @IsString()
  @MinLength(4, { message: 'El número de documento debe tener al menos 4 caracteres' })
  @MaxLength(40, { message: 'El número de documento no puede exceder 40 caracteres' })
  @Matches(/^[A-Za-z0-9]+([-/][A-Za-z0-9]+)*$/, {
    message: 'El número de documento solo admite letras, números, guiones (-) y barras (/) sin espacios',
  })
  document_number: string;

  @IsNotEmpty({ message: 'La fecha de emisión es obligatoria' })
  issue_date: Date;

  @IsNotEmpty({ message: 'El emisor del documento es obligatorio' })
  @IsString()
  @MinLength(3, { message: 'El emisor debe tener al menos 3 caracteres' })
  @MaxLength(100, { message: 'El emisor no puede exceder 100 caracteres' })
  issuer_name?: string;

  @IsNotEmpty({ message: 'Debes adjuntar el archivo del documento' })
  @IsString()
  storage_url: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  vuce_dr_number?: string;
}
