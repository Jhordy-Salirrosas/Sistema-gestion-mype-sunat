import { esDocumentoIntegramenteGratuito } from '../../freeInvoicePolicy';
import {
  IsString,
  Matches,
  IsInt,
  IsNumber,
  IsDateString,
  IsObject,
  IsOptional,
  Min,
  Max,
  Length,
  IsNotEmpty,
  IsPositive,
  registerDecorator,
  ValidateIf,
  type ValidationArguments,
} from 'class-validator';
import { RAZON_SOCIAL_ALFANUM_RE, RAZON_SOCIAL_PERMITIDA_RE } from '../../domain/rules/taxpayerIdValidator';
import { cantidadValidaParaUnidad } from '../../sunatCatalogsQuery';
import { IsSerieValid } from '../validators/isSerieValidDecorator';

function CantidadEnteraPorUnidadEnPayload() {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'cantidadEnteraPorUnidadEnPayload',
      target: object.constructor,
      propertyName,
      options: {
        message: 'cantidad: la cantidad debe ser entera y positiva para esta unidad',
      },
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          const tipo = (args.object as { tipo_comprobante?: unknown }).tipo_comprobante;
          if (tipo === '07' || tipo === '08' || !value || typeof value !== 'object' || Array.isArray(value)) {
            return true;
          }
          const lineas = (value as { lineas?: unknown }).lineas;
          if (!Array.isArray(lineas)) return true;
          return lineas.every((item) => {
            if (!item || typeof item !== 'object') return true;
            const linea = item as { unidad?: unknown; cantidad?: unknown };
            if (typeof linea.unidad !== 'string' || !linea.unidad.trim()) return true;
            if (typeof linea.cantidad !== 'number') return true;
            return cantidadValidaParaUnidad(linea.cantidad, linea.unidad);
          });
        },
      },
    });
}

export class CreateInvoiceDto {
  @IsNotEmpty()
  @IsString()
  @Matches(/^[0-9]{11}$/, { message: 'El RUC emisor debe tener 11 dígitos numéricos' })
  ruc_emisor: string;

  @IsNotEmpty()
  @IsString()
  @IsSerieValid()
  serie: string;

  @IsNotEmpty()
  @IsInt()
  @Min(1)
  @Max(99999999)
  correlativo: number;

  @IsNotEmpty()
  @IsString()
  @Length(2, 2, {
    message: 'El tipo de comprobante debe ser 2 dígitos (01, 03, ...)',
  })
  tipo_comprobante: string;

  @IsNotEmpty()
  @IsNumber({ maxDecimalPlaces: 2 })
  @ValidateIf(o => o.monto_total !== 0 || !esDocumentoIntegramenteGratuito(o.tipo_comprobante, o.payload_ubl?.lineas))
  @IsPositive()
  monto_total: number;

  @IsNotEmpty()
  @IsDateString()
  fecha_emision: string;

  @IsNotEmpty()
  @IsObject()
  @CantidadEnteraPorUnidadEnPayload()
  payload_ubl: Record<string, unknown>;

  /**
   * TA-60: documento del adquirente (Catálogo 06).
   *
   * Opcional en el DTO a propósito, porque la obligación depende del tipo de
   * comprobante y del importe, y eso lo decide `validarAdquirente` con un
   * mensaje que explica cuál de las dos reglas se incumplió. Marcarlo
   * `@IsNotEmpty` aquí haría fallar una boleta sin documento por debajo de los
   * S/ 700, que es una emisión perfectamente legal.
   */
  @IsOptional()
  @IsString()
  customer_identity_type?: string;

  @IsOptional()
  @IsString()
  customer_identity_number?: string;

  @IsOptional()
  @IsString()
  @Matches(/\S/, { message: 'customer_legal_name: la razón social no puede quedar en blanco' })
  @Matches(RAZON_SOCIAL_ALFANUM_RE, {
    message: 'customer_legal_name: la razón social debe incluir letras o números',
  })
  @Matches(RAZON_SOCIAL_PERMITIDA_RE, {
    message:
      'customer_legal_name: la razón social solo admite letras, números y signos comerciales habituales',
  })
  customer_legal_name?: string;

  /**
   * Referencia a la nota de crédito/débito (columnas de `invoices`).
   *
   * Se copian al registrar el comprobante porque la bandeja lee estas columnas
   * y no el `payload_ubl`: sin ellas la nota aparecía sin documento de origen
   * aunque el XML sí lo llevara.
   */
  @IsOptional()
  @IsString()
  referenced_document_type?: string;

  @IsOptional()
  @IsString()
  referenced_series_correlative?: string;

  /**
   * UUID del comprobante que la nota afecta (TA-66).
   *
   * `referenced_series_correlative` es el número que se ve en el mostrador
   * (`F001-00000053`), pero el control de saldo suma las notas previas por esta
   * columna. Dejarla en NULL hacía que `ControlSaldoNotas` no viera ninguna nota
   * anterior (`devuelto: 0`) y una segunda Nota de Crédito podía devolver más de
   * lo que vale la factura. La resuelve `verificarDocumentoOrigen()`, que ya
   * busca el origen por número antes de reservar correlativo.
   */
  @IsOptional()
  @IsString()
  referenced_invoice_id?: string;

  @IsOptional()
  @IsString()
  credit_debit_reason_code?: string;
}
