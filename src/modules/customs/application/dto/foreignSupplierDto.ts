import { IsBoolean, IsEmail, IsOptional, IsString, Length, Matches, MinLength } from 'class-validator';

/**
 * Campos editables del proveedor del exterior.
 * La creación exige `businessName` y `countryCode`; se validan en el servicio
 * para no duplicar dos DTO casi idénticos.
 */
export class ForeignSupplierDto {
  @IsOptional() @IsString() @Length(1, 30) taxId?: string;
  @IsOptional() @IsString() @MinLength(2, { message: 'La razón social debe tener al menos 2 caracteres' })
  businessName?: string;
  @IsOptional() @IsString() @Length(2, 2) countryCode?: string;
  @IsOptional() @IsString() defaultCurrency?: string;
  @IsOptional() @IsBoolean() isRelated?: boolean;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() postalCode?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[0-9+\-()\s]{6,20}$/, {
    message: 'El teléfono solo admite dígitos, espacios y los signos + - ( )',
  })
  phone?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[^\d]*$/, { message: 'El nombre de contacto no puede contener números' })
  contactName?: string;
  @IsOptional() @IsString() paymentTerms?: string;
  @IsOptional() @IsString() bankName?: string;
  @IsOptional() @IsString() bankAccount?: string;
  @IsOptional() @IsString() swiftCode?: string;
  @IsOptional() @IsString() vesselName?: string;
  @IsOptional() @IsString() voyageNumber?: string;
  @IsOptional() @IsString() blNumber?: string;
  @IsOptional() @IsString() portOrigin?: string;
}
