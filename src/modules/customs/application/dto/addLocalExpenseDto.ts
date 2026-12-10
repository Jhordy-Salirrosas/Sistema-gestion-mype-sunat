import {
  IsBoolean,
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export class AddLocalExpenseDto {
  @IsNotEmpty({ message: 'El ID del expediente de embarque es obligatorio' })
  @IsString()
  shipment_id: string;

  @IsOptional()
  @IsString()
  purchase_id?: string;

  @IsNotEmpty({ message: 'El RUC del proveedor local es obligatorio' })
  @IsString()
  @Matches(/^(10|20)\d{9}$/, {
    message: 'El RUC del proveedor debe tener 11 dígitos e iniciar con 10 o 20',
  })
  supplier_ruc: string;

  @IsNotEmpty({ message: 'La razón social del proveedor es obligatoria' })
  @IsString()
  @MaxLength(120, { message: 'La razón social no puede superar 120 caracteres' })
  supplier_name: string;

  @IsNotEmpty({ message: 'El concepto del gasto es obligatorio (ej. ALMACENAJE, AGENCIA, TRANSPORTE_LOCAL)' })
  @IsString()
  expense_concept: string;

  @IsNotEmpty({ message: 'La serie y número del comprobante es obligatorio (ej. F001-00012345)' })
  @IsString()
  @MaxLength(30, { message: 'La serie y número no puede superar 30 caracteres' })
  @Matches(/^[A-Za-z0-9]{3,4}-[A-Za-z0-9]{1,15}$/, {
    message: 'La serie y número debe tener formato válido sin espacios (ej. F001-00012345)',
  })
  invoice_serial_number: string;

  @IsNotEmpty({ message: 'La fecha de emisión del comprobante es obligatoria' })
  @IsDateString({}, { message: 'La fecha de emisión debe tener formato ISO válido' })
  issue_date: string;

  @IsNumber()
  @IsPositive({ message: 'El valor neto (base imponible) debe ser mayor a 0' })
  net_amount_pen: number;

  @IsNumber()
  @Min(0, { message: 'El monto de IGV no puede ser negativo' })
  igv_amount_pen: number;

  @IsNumber()
  @IsPositive({ message: 'El total de la factura debe ser mayor a 0' })
  total_amount_pen: number;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'La tasa de detracción SPOT no puede ser negativa' })
  spot_detraction_rate?: number = 0.0;

  @IsOptional()
  @IsBoolean()
  is_capitalizable?: boolean = true;

  @IsOptional()
  @IsString()
  proration_method?: string = 'VALOR_FOB'; // VALOR_FOB, PESO_BRUTO, UNIDADES
}
