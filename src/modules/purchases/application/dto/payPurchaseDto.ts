import { IsIn, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { AUndefinedSiVacio } from '../../../../common/validators/emptyStringTransform';

export class PayPurchaseDto {
  @IsOptional() @IsNumber() @Min(0.01) amount?: number;
  @IsOptional() @IsString() paymentDate?: string;
  @IsOptional() @IsIn(['EFECTIVO', 'TRANSFERENCIA', 'CHEQUE', 'DEPOSITO']) paymentMethod?: string;
  @IsOptional() @IsString() @MaxLength(120) bankName?: string;
  @IsOptional() @IsString() @MaxLength(60) referenceNumber?: string;
  @IsOptional() @IsString() @MaxLength(8000000) documentUrl?: string;
  @IsOptional() @IsString() @MaxLength(180) documentFileName?: string;
  /**
   * Cuenta de tesorería (`GET /accounting/treasury-accounts`) de la que sale el
   * pago. Si no llega se usa la cuenta de la regla PAGO o la caja principal.
   */
  @AUndefinedSiVacio() @IsOptional() @IsUUID() treasuryAccountId?: string;
}

export class ConfirmImportPurchaseDto {
  @IsOptional() @IsString() @MaxLength(60) purchaseDocNumber?: string;
  @IsOptional() @IsString() @MaxLength(8000000) purchaseDocUrl?: string;
  @IsOptional() @IsString() @MaxLength(180) documentFileName?: string;
  @IsOptional() @IsNumber() @Min(0) paidAmount?: number;
  @IsOptional() @IsString() paymentDate?: string;
  @IsOptional() @IsIn(['EFECTIVO', 'TRANSFERENCIA', 'CHEQUE', 'DEPOSITO']) paymentMethod?: string;
  @IsOptional() @IsString() @MaxLength(120) bankName?: string;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  @AUndefinedSiVacio() @IsOptional() @IsUUID() treasuryAccountId?: string;
}
