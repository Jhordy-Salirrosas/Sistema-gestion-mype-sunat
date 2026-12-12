import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../../../database/prismaService';
import {
  INVENTORY_MOVEMENT_REPOSITORY_PORT,
  type IInventoryMovementRepositoryPort,
} from '../../domain/ports/IInventoryMovementRepositoryPort';
import { Ple13_1FlatFileWriterAdapter, Ple13_1MovementInput } from '../../infrastructure/adapters/ple13_1FlatFileWriterAdapter';
import { Ple12_1FlatFileWriterAdapter, Ple12_1MovementInput } from '../../infrastructure/adapters/ple12_1FlatFileWriterAdapter';
import { ExportPleBookDto } from '../dto/exportPleBookDto';

@Injectable()
export class GeneratePleBookUseCase {
  constructor(
    @Inject(INVENTORY_MOVEMENT_REPOSITORY_PORT)
    private readonly movementRepository: IInventoryMovementRepositoryPort,
    private readonly ple13Adapter: Ple13_1FlatFileWriterAdapter,
    private readonly ple12Adapter: Ple12_1FlatFileWriterAdapter,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async execute(dto: ExportPleBookDto, companyId: string, companyRuc: string) {
    if (!companyId) throw new BadRequestException('company_id requerido.');
    if (!companyRuc) throw new BadRequestException('RUC de la empresa requerido.');

    const monthStr = dto.month || '00';
    if (!/^(00|0[1-9]|1[0-2])$/.test(monthStr)) {
      throw new BadRequestException('El mes debe tener formato 00 (anual) o 01 a 12.');
    }

    const monthNum = monthStr === '00' ? 0 : Number(monthStr);
    const startDate = monthNum === 0
      ? new Date(Date.UTC(dto.fiscal_year, 0, 1, 0, 0, 0))
      : new Date(Date.UTC(dto.fiscal_year, monthNum - 1, 1, 0, 0, 0));
    const endDate = monthNum === 0
      ? new Date(Date.UTC(dto.fiscal_year, 11, 31, 23, 59, 59, 999))
      : new Date(Date.UTC(dto.fiscal_year, monthNum, 0, 23, 59, 59, 999));

    const rawMovements = await this.movementRepository.findAllByCompany(
      companyId,
      startDate,
      endDate,
    );

    // Orden cronológico ascendente obligatorio para libros PLE SUNAT
    const movements = [...rawMovements].sort((a, b) => {
      const timeDiff = new Date(a.movementDate).getTime() - new Date(b.movementDate).getTime();
      if (timeDiff !== 0) return timeDiff;
      const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return aCreated - bCreated;
    });

    // Determinar método de valuación real de la empresa: '1' = PEPS (FIFO), '2' = Promedio Ponderado
    let valuationMethodCode: '1' | '2' = '2';
    if (this.prisma?.company?.findUnique) {
      const company = await this.prisma.company.findUnique({
        where: { id: companyId },
        select: { inventory_cost_method: true },
      });
      if (company?.inventory_cost_method === 'FIFO') {
        valuationMethodCode = '1';
      }
    }

    const periodStr = `${dto.fiscal_year}${monthStr}00`;

    if (dto.book_type === '13.1') {
      const inputs: Ple13_1MovementInput[] = movements.map((m, idx) => ({
        periodYearMonth: periodStr,
        cuo: `M-${dto.fiscal_year}-${idx + 1}`,
        entryNumber: `M${idx + 1}`,
        establishmentCode: (m.sunatEstablishmentCode || '0000').padStart(4, '0').slice(0, 4),
        catalogCode: '9',
        typeCode: m.sunatTypeCode || '01',
        sku: m.sku,
        documentDate: m.movementDate,
        documentTypeCode: m.documentTypeCode || '00',
        documentSerial: m.documentSerial || '-',
        documentNumber: m.documentNumber || '-',
        operationTypeCode: m.operationTypeCode,
        description: m.productDescription,
        unitCode: m.sunatUnitCode || 'NIU',
        valuationMethodCode,
        direction: m.direction,
        quantity: m.quantity,
        unitCost: m.unitCost,
        totalCost: m.totalCost,
        resultingStock: m.resultingStock,
        resultingAverageCost: m.resultingUnitCost,
        resultingTotalValue: m.resultingTotalValue,
        statusIndicator: '1',
      }));

      return this.ple13Adapter.generate(companyRuc, dto.fiscal_year, inputs, monthStr);
    }

    // 12.1
    const inputs12: Ple12_1MovementInput[] = movements.map((m, idx) => ({
      periodYearMonth: periodStr,
      cuo: `M-${dto.fiscal_year}-${idx + 1}`,
      entryNumber: `M${idx + 1}`,
      establishmentCode: (m.sunatEstablishmentCode || '0000').padStart(4, '0').slice(0, 4),
      catalogCode: '9',
      typeCode: m.sunatTypeCode || '01',
      sku: m.sku,
      documentDate: m.movementDate,
      documentTypeCode: m.documentTypeCode || '00',
      documentSerial: m.documentSerial || '-',
      documentNumber: m.documentNumber || '-',
      operationTypeCode: m.operationTypeCode,
      description: m.productDescription,
      unitCode: m.sunatUnitCode || 'NIU',
      direction: m.direction,
      quantity: m.quantity,
      resultingStock: m.resultingStock,
      statusIndicator: '1',
    }));

    return this.ple12Adapter.generate(companyRuc, dto.fiscal_year, inputs12, monthStr);
  }
}

