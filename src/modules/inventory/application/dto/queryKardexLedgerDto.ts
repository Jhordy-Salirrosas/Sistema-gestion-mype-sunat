import { IsDateString, IsIn, IsOptional, IsString } from 'class-validator';

export class QueryKardexLedgerDto {
  @IsString()
  @IsOptional()
  product_id?: string;

  @IsString()
  @IsOptional()
  sku?: string;

  @IsString()
  @IsOptional()
  warehouse_code?: string;

  @IsDateString({}, { message: 'start_date debe tener formato de fecha ISO válido.' })
  @IsOptional()
  start_date?: string;

  @IsDateString({}, { message: 'end_date debe tener formato de fecha ISO válido.' })
  @IsOptional()
  end_date?: string;

  @IsIn(['PROMEDIO', 'FIFO'], { message: 'El método debe ser PROMEDIO o FIFO.' })
  @IsOptional()
  metodo?: 'PROMEDIO' | 'FIFO';
}

