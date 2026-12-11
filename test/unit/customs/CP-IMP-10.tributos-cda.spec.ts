import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TaxLiquidationEngine } from '../../../src/modules/customs/domain/rules/TaxLiquidationEngine';
import { SendSettlementToPayablesUseCase } from '../../../src/modules/customs/application/use-cases/sendSettlementToPayablesUseCase';
import { PaySettlementUseCase } from '../../../src/modules/customs/application/use-cases/paySettlementUseCase';
import { SettlementStatus } from '../../../src/modules/customs/domain/enums/settlementStatus.enum';

describe('CP-IMP-10 | Liquidar y Pagar Tributos CDA', () => {
  it('CP-IMP-10-01 | Escenario principal: liquida tributos CDA y envía deuda tributaria a Cuentas por Pagar Compras', async () => {
    const liquidation = TaxLiquidationEngine.calculate({
      fobUsd: 10000,
      freightUsd: 1000,
      insuranceUsd: 100,
      exchangeRate: 3.8,
      adValoremRate: 6,
      perceptionRate: 3.5,
      customsCode: '118',
      declarationYear: 2026,
      declarationCorrelative: '458921',
    });
    expect(liquidation.totalPayableToSunatPen).toBeGreaterThan(0);

    const settlementRepo: any = {
      findSettlementById: jest.fn().mockResolvedValue({
        id: 'set-1',
        cda_number: '11826001022383',
        settlement_type: 'TIPO_0010_DECLARACION',
        amount_pen: '369.93',
        status: SettlementStatus.GENERADA,
        declaration: { dua_number: '118-2026-10-822383', shipment_id: 'ship-1' },
      }),
      markSettlementSentToPayables: jest.fn().mockResolvedValue({
        id: 'set-1',
        status: SettlementStatus.GARANTIZADA,
        bank_operation_number: 'CXP-CDA-1234',
      }),
    };
    const shipmentRepo: any = { addEvent: jest.fn().mockResolvedValue({}) };
    const prismaMock: any = {
      accountingRule: {
        findMany: jest.fn().mockResolvedValue([
          { line_order: 1, account_code: '659' },
          { line_order: 3, account_code: '4212' },
        ]),
      },
      nationalPurchase: {
        create: jest.fn().mockResolvedValue({ id: 'pur-99', purchase_number: 'CXP-CDA-1234' }),
      },
    };
    const accountingMock: any = { execute: jest.fn().mockResolvedValue({}) };

    const useCase = new SendSettlementToPayablesUseCase(settlementRepo, shipmentRepo, prismaMock, accountingMock);
    const result = await useCase.execute('set-1', 'comp-1');
    expect(result.status).toBe(SettlementStatus.GARANTIZADA);
    expect(prismaMock.nationalPurchase.create).toHaveBeenCalledTimes(1);
  });

  it('CP-IMP-10-02 | Escenario de error: rechaza envío o pago si CDA no existe o ya se encuentra PAGADA', async () => {
    const settlementRepo: any = { findSettlementById: jest.fn(), registerSettlementPayment: jest.fn() };
    const shipmentRepo: any = { findShipmentById: jest.fn(), updateShipmentStatus: jest.fn(), addEvent: jest.fn() };
    const payUseCase = new PaySettlementUseCase(settlementRepo, shipmentRepo);

    settlementRepo.findSettlementById.mockResolvedValueOnce(null);
    await expect(
      payUseCase.execute('invalid-id', { bank_code: 'BCP', bank_operation_number: '1234' }),
    ).rejects.toThrow(NotFoundException);

    settlementRepo.findSettlementById.mockResolvedValueOnce({
      id: 'set-1',
      cda_number: '11826100104589',
      status: SettlementStatus.PAGADA,
    });
    await expect(
      payUseCase.execute('set-1', { bank_code: 'BCP', bank_operation_number: '1234' }),
    ).rejects.toThrow(BadRequestException);
  });
});
