import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AddLocalExpenseDto } from '../dto/addLocalExpenseDto';
import {
  LANDED_COST_REPOSITORY_PORT,
  type ILandedCostRepositoryPort,
} from '../../domain/ports/landedCostRepositoryPort';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';

@Injectable()
export class AddLocalExpenseUseCase {
  constructor(
    @Inject(LANDED_COST_REPOSITORY_PORT)
    private readonly landedCostRepository: ILandedCostRepositoryPort,
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository: ICustomsShipmentRepositoryPort,
  ) {}

  async execute(dto: AddLocalExpenseDto, companyId: string): Promise<any> {
    const shipment = await this.shipmentRepository.findShipmentById(dto.shipment_id, companyId);
    if (!shipment) {
      throw new NotFoundException(
        `Expediente con ID '${dto.shipment_id}' no encontrado en su empresa`,
      );
    }

    const parsedDate = new Date(dto.issue_date);
    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.getTime() > Date.now() + 24 * 60 * 60 * 1000
    ) {
      throw new BadRequestException('La fecha de emisión es inválida o no puede ser futura.');
    }

    const net = Number(dto.net_amount_pen || 0);
    const igv = Number(dto.igv_amount_pen ?? 0);
    if (net <= 0 || igv < 0 || igv > Number((net * 0.18 + 0.05).toFixed(2))) {
      throw new BadRequestException(
        'El monto neto debe ser mayor a 0 y el IGV no puede superar el 18% del neto.',
      );
    }

    const normalizedSerial = dto.invoice_serial_number.trim().toUpperCase();
    const existing = await this.landedCostRepository.findLocalExpensesByShipmentId(
      dto.shipment_id,
      companyId,
    );
    if (
      Array.isArray(existing) &&
      existing.some(
        (e: any) =>
          String(e.supplier_ruc || '').trim() === dto.supplier_ruc.trim() &&
          String(e.invoice_serial_number || '').trim().toUpperCase() === normalizedSerial,
      )
    ) {
      throw new BadRequestException(
        `La factura ${normalizedSerial} del RUC ${dto.supplier_ruc} ya fue vinculada a este expediente.`,
      );
    }

    const expense = await this.landedCostRepository.addLocalExpense({
      shipmentId: dto.shipment_id,
      purchaseId: dto.purchase_id,
      supplierRuc: dto.supplier_ruc.trim(),
      supplierName: dto.supplier_name.trim(),
      expenseConcept: dto.expense_concept,
      invoiceSerialNumber: normalizedSerial,
      issueDate: parsedDate,
      netAmountPen: net,
      igvAmountPen: igv,
      totalAmountPen: Number((net + igv).toFixed(2)),
      spotDetractionRate: dto.spot_detraction_rate ?? 0.0,
      isCapitalizable: dto.is_capitalizable ?? true,
      prorationMethod: dto.proration_method ?? 'VALOR_FOB',
    });

    await this.shipmentRepository.addEvent({
      shipmentId: dto.shipment_id,
      eventType: 'GASTO_LOCAL',
      eventTimestamp: new Date(),
      registeredBy: 'CONTABILIDAD',
      referenceCode: normalizedSerial,
      eventValue: `${dto.expense_concept} | Neto: S/ ${net.toFixed(2)} | Prov: ${dto.supplier_name.trim()}`,
    });

    return expense;
  }
}
