import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../../database/prismaService';
import { GenerateAccountingEntryUseCase } from '../../../accounting/application/use-cases/generateAccountingEntryUseCase';
import {
  CUSTOMS_SETTLEMENT_REPOSITORY_PORT,
  type ICustomsSettlementRepositoryPort,
} from '../../domain/ports/customsSettlementRepositoryPort';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';
import { SettlementStatus } from '../../domain/enums/settlementStatus.enum';

@Injectable()
export class SendSettlementToPayablesUseCase {
  constructor(
    @Inject(CUSTOMS_SETTLEMENT_REPOSITORY_PORT)
    private readonly settlementRepository: ICustomsSettlementRepositoryPort,
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository: ICustomsShipmentRepositoryPort,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly accounting?: GenerateAccountingEntryUseCase,
  ) {}

  async execute(settlementId: string, companyId: string): Promise<{
    settlement: any;
    payable_id: string;
    payable_number: string;
    status: string;
    message: string;
  }> {
    const settlement = await this.settlementRepository.findSettlementById(settlementId, companyId);
    if (!settlement) {
      throw new NotFoundException(`Liquidación de cobranza con ID '${settlementId}' no encontrada`);
    }

    if (settlement.status === SettlementStatus.PAGADA) {
      throw new BadRequestException(
        `La liquidación ${settlement.cda_number || settlement.id} ya se encuentra PAGADA.`,
      );
    }

    if (settlement.status === SettlementStatus.ANULADA) {
      throw new BadRequestException(
        `La liquidación ${settlement.cda_number || settlement.id} está ANULADA.`,
      );
    }

    if (settlement.status === SettlementStatus.GARANTIZADA && settlement.voucher_storage_url?.startsWith('payable:')) {
      throw new BadRequestException(
        `Esta liquidación ya fue enviada a Cuentas por Pagar (${settlement.bank_operation_number || 'CxP'}). Confirma el pago desde el módulo de Compras.`,
      );
    }

    const amountPen = Math.round(Number(settlement.amount_pen || 0) * 100) / 100;
    if (!(amountPen > 0)) {
      throw new BadRequestException('El monto en PEN de la liquidación CDA debe ser mayor a 0.');
    }

    if (!this.prisma?.nationalPurchase) {
      throw new Error('PrismaService no disponible para registrar la Cuenta por Pagar.');
    }

    const cdaCode = settlement.cda_number || settlement.settlement_number || 'CDA-SUNAT';
    const duaNumber = settlement.declaration?.dua_number || 'DAM';
    const cuotaLabel = String(settlement.settlement_type || '').includes('0026')
      ? 'Cuota 0026 — Percepción IGV'
      : String(settlement.settlement_type || '').includes('0027')
        ? 'Cuota 0027 — Multa Aduanera'
        : 'Cuota 0010 — Tributos e IGV/IPM';

    const reglas = await this.prisma.accountingRule.findMany({
      where: { company_id: companyId, process_code: 'GASTO', is_active: true },
      orderBy: { line_order: 'asc' },
    });
    const lineas = new Set(reglas.map((r) => r.line_order));
    if (this.accounting && (reglas.length === 0 || ![1, 3].every((n) => lineas.has(n)))) {
      throw new BadRequestException(
        'Las reglas contables GASTO (líneas 1 y 3) están incompletas. Configúrelas para enviar CDA a Compras.',
      );
    }

    const now = new Date();
    const payableNumber = `CXP-CDA-${Date.now().toString().slice(-8)}`;
    const compra = await this.prisma.nationalPurchase.create({
      data: {
        company_id: companyId,
        purchase_number: payableNumber,
        supplier_doc_type: '6',
        supplier_doc_number: '20131312955',
        supplier_name: 'SUNAT - SUPERINTENDENCIA NACIONAL DE ADUANAS',
        document_type_code: '00',
        document_serial: 'CDA',
        document_number: String(cdaCode).slice(0, 20),
        issue_date: now,
        due_date: settlement.due_date ? new Date(settlement.due_date) : now,
        accounting_date: now,
        currency_code: 'PEN',
        exchange_rate: null,
        net_amount: amountPen,
        igv_amount: 0,
        total_amount: amountPen,
        status: 'REGISTRADA',
        reception_status: 'RECIBIDA',
        paid_amount: 0,
        notes: `CDA-SETTLEMENT:${settlement.id} · DAM ${duaNumber} · CDA ${cdaCode} · ${cuotaLabel}`,
      },
    });

    if (this.accounting) {
      const porOrden = new Map(reglas.map((r) => [r.line_order, r.account_code]));
      const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      await this.accounting.execute({
        companyId,
        period,
        entryDate: now.toISOString(),
        glosa: `Tributos Aduaneros SUNAT DAM ${duaNumber} (CDA ${cdaCode}) · ${cuotaLabel}`,
        sourceModule: 'MANUAL_PAYABLE',
        journalCode: 'GAS',
        sourceReferenceId: compra.id,
        idempotencyKey: `cda-payable:${compra.id}`,
        lines: [
          {
            lineOrder: 1,
            accountCode: porOrden.get(1)!,
            accountName: 'Tributos / Gastos de Importación',
            debitAmount: amountPen,
            creditAmount: 0,
          },
          {
            lineOrder: 2,
            accountCode: porOrden.get(3)!,
            accountName: 'Cuentas por pagar diversas / SUNAT',
            debitAmount: 0,
            creditAmount: amountPen,
          },
        ],
      });
    }

    const updatedSettlement = this.settlementRepository.markSettlementSentToPayables
      ? await this.settlementRepository.markSettlementSentToPayables({
          settlementId: settlement.id,
          payableId: compra.id,
          payableNumber,
        })
      : settlement;

    const shipmentId = settlement.declaration?.shipment_id || settlement.declaration?.shipment?.id;
    if (shipmentId) {
      await this.shipmentRepository.addEvent({
        shipmentId,
        eventType: 'ENVIO_CXP_SUNAT',
        eventTimestamp: now,
        registeredBy: 'ADUANAS',
        referenceCode: String(cdaCode),
        eventValue: `CDA enviado a Compras (${payableNumber}) por S/ ${amountPen.toFixed(2)} — Pendiente de pago en Tesorería/Compras`,
      });
    }

    return {
      settlement: updatedSettlement,
      payable_id: compra.id,
      payable_number: payableNumber,
      status: SettlementStatus.GARANTIZADA,
      message: `CDA ${cdaCode} enviado a Cuentas por Pagar de Compras (${payableNumber}). Cuando Compras registre el pago, la liquidación pasará automáticamente a PAGADA.`,
    };
  }
}
