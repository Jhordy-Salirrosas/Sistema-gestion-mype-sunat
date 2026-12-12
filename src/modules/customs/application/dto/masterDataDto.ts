import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { RAZON_SOCIAL_ALFANUM_RE, RAZON_SOCIAL_PERMITIDA_RE } from '../../../invoices/domain/rules/taxpayerIdValidator';
import { IsPartnerDocument, TRADE_NAME_SIN_NUMEROS_RE } from '../validators/partnerInputValidation';

export class UpsertCurrencyDto {
  @IsString()
  @Length(3, 3)
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  symbol!: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  decimals?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateExchangeRateDto {
  @IsString()
  @Length(3, 3)
  baseCurrency!: string;

  @IsString()
  @Length(3, 3)
  quoteCurrency!: string;

  @IsNumber()
  @Min(0.000001)
  rate!: number;

  @IsDateString()
  date!: string;

  @IsOptional()
  @IsString()
  source?: string;
}

export class UpsertIncotermDto {
  @IsString()
  @Length(3, 3)
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  version?: string;

  @IsOptional()
  @IsBoolean()
  namedPlaceRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class BasePartnerOptionalFieldsDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/\S/, { message: 'tradeName: el nombre comercial no puede quedar en blanco.' })
  @Matches(TRADE_NAME_SIN_NUMEROS_RE, {
    message: 'tradeName: el nombre comercial no debe contener números.',
  })
  tradeName?: string;

  @IsOptional()
  @IsString()
  @Length(2, 2)
  countryCode?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roles?: string[];

  @IsOptional()
  @IsString()
  paymentTerms?: string;

  @IsOptional()
  @IsBoolean()
  hasCredit?: boolean;

  @IsOptional()
  @IsBoolean()
  allowsDiscount?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  creditLimit?: number;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  postalCode?: string;

  @IsOptional()
  @IsString()
  contactName?: string;

  @IsOptional()
  @IsString()
  bankName?: string;

  @IsOptional()
  @IsString()
  accountNumber?: string;

  @IsOptional()
  @IsString()
  swiftCode?: string;

  @IsOptional()
  @IsBoolean()
  isRelated?: boolean;

  @IsOptional()
  @IsString()
  vesselName?: string;

  @IsOptional()
  @IsString()
  voyageNumber?: string;

  @IsOptional()
  @IsString()
  blNumber?: string;

  @IsOptional()
  @IsString()
  portOrigin?: string;
}

export class CreatePartnerDto extends BasePartnerOptionalFieldsDto {
  @IsString()
  @IsIn(['0', '1', '4', '6'])
  docType!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  @IsPartnerDocument()
  docNumber!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @Matches(RAZON_SOCIAL_ALFANUM_RE, {
    message: 'legalName: la razón social debe incluir letras o números.',
  })
  @Matches(RAZON_SOCIAL_PERMITIDA_RE, {
    message:
      'legalName: la razón social solo admite letras, números y signos comerciales habituales.',
  })
  legalName!: string;
}

export class UpdatePartnerDto extends BasePartnerOptionalFieldsDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(RAZON_SOCIAL_ALFANUM_RE, {
    message: 'legalName: la razón social debe incluir letras o números.',
  })
  @Matches(RAZON_SOCIAL_PERMITIDA_RE, {
    message:
      'legalName: la razón social solo admite letras, números y signos comerciales habituales.',
  })
  legalName?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AddPartnerAddressDto {
  @IsOptional()
  @IsString()
  label?: string;

  @IsString()
  @IsNotEmpty()
  address!: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  @Length(2, 2)
  countryCode?: string;

  @IsOptional()
  @IsString()
  postalCode?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class AddPartnerContactDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  position?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class AddPartnerBankAccountDto {
  @IsString()
  @IsNotEmpty()
  bankName!: string;

  @IsOptional()
  @IsString()
  @Length(2, 2)
  bankCountry?: string;

  @IsString()
  @IsNotEmpty()
  accountNumber!: string;

  @IsOptional()
  @IsString()
  cci?: string;

  @IsOptional()
  @IsString()
  swift?: string;

  @IsOptional()
  @IsString()
  iban?: string;

  @IsOptional()
  @IsString()
  beneficiary?: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpsertDocumentTypeDto {
  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedFormats?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertAccountingMappingDto {
  @IsString()
  @IsNotEmpty()
  processCode!: string;

  @IsString()
  @IsNotEmpty()
  roleCode!: string;

  @IsString()
  @IsNotEmpty()
  accountCode!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertPartnerTaxStatusDto {
  @IsIn(['RETENCION', 'PERCEPCION', 'BUEN_CONTRIBUYENTE'])
  indicator!: 'RETENCION' | 'PERCEPCION' | 'BUEN_CONTRIBUYENTE';

  @IsBoolean()
  value!: boolean;

  @IsDateString()
  validFrom!: string;

  @IsOptional()
  @IsDateString()
  validTo?: string;

  @IsOptional()
  @IsIn(['MANUAL', 'SUNAT'])
  source?: 'MANUAL' | 'SUNAT';

  @IsOptional()
  @IsString()
  updatedBy?: string;
}

export class UpsertCountryDto {
  @IsString()
  @Length(2, 3)
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpsertPortDto {
  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  countryCode?: string;

  @IsOptional()
  @IsString()
  type?: string; // ORIGEN, DESTINO, AMBOS

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateExchangeRateDto {
  @IsNumber()
  @Min(0.000001)
  rate!: number;

  @IsOptional()
  @IsString()
  source?: string;
}

export class UpsertCustomsServiceDto {
  @IsString()
  @IsNotEmpty()
  sku!: string;

  @IsString()
  @IsNotEmpty()
  description!: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  sunatUnitCode?: string;

  @IsOptional()
  @IsString()
  taxAffectation?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  salePrice?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertCustomsOfficeDto {
  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertAuthorizedBankDto {
  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertVuceEntityDto {
  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  sector!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertCustomsBrokerDto {
  @IsString()
  @IsNotEmpty({ message: 'El código SUNAT de la agencia es obligatorio' })
  @Matches(/^[A-Za-z0-9]{2,10}$/, {
    message: 'El código SUNAT debe tener entre 2 y 10 caracteres alfanuméricos (ej. 0014)',
  })
  brokerCode!: string;

  @IsString()
  @IsNotEmpty({ message: 'La razón social de la agencia de aduanas es obligatoria' })
  businessName!: string;

  @IsString()
  @IsNotEmpty({ message: 'La jurisdicción aduanera es obligatoria' })
  jurisdiction!: string;

  @IsOptional()
  @IsBoolean()
  mandateActive?: boolean;
}

