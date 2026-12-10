import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SendSettlementToPayablesUseCase } from '../../../src/modules/customs/application/use-cases/sendSettlementToPayablesUseCase';
import { SettlementStatus } from '../../../src/modules/customs/domain/enums/settlementStatus.enum';
import type { ICustomsSettlementRepositoryPort } from '../../../src/modules/customs/domain/ports/customsSettlementRepositoryPort';
import type { ICustomsShipmentRepositoryPort } from '../../../src/modules/customs/domain/ports/customsShipmentRepositoryPort';
import { PurchasesService } from '../../../src/modules/purchases/application/services/purchasesService';

describe('Sincronización Bidireccional CDA ↔ Compras (Cuentas por Pagar)', () => {
  it('SendSettlementToPayablesUseCase crea CxP en Compras, deja CDA en GARANTIZADA (sin dar Levante aún) y evita duplicados', async () => {
    const settlementRepo: jest.Mocked<ICustomsSettlementRepositoryPort> = {
      createSettlements: jest.fn(),
      findSettlementById: jest.fn(),
      findSettlementsByDeclarationId: jest.fn(),
      findPendingSettlementsByCompany: jest.fn(),
      registerSettlementPayment: jest.fn(),
      markSettlementSentToPayables: jest.fn().mockResolvedValue({
        id: 'set-1',
        status: SettlementStatus.GARANTIZADA,
        bank_operation_number: 'CXP-CDA-1234',
        voucher_storage_url: 'payable:pur-99',
      }),
    };
    const shipmentRepo: jest.Mocked<ICustomsShipmentRepositoryPort> = {
      createShipment: jest.fn(),
      updateShipmentStatus: jest.fn(),
      findShipmentById: jest.fn(),
      findShipmentByNumber: jest.fn(),
      listShipments: jest.fn(),
      addDocument: jest.fn(),
      addEvent: jest.fn().mockResolvedValue({}),
      getShipmentEvents: jest.fn(),
      getShipmentDocuments: jest.fn(),
    };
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

    const useCase = new SendSettlementToPayablesUseCase(
      settlementRepo,
      shipmentRepo,
      prismaMock,
      accountingMock,
    );

    settlementRepo.findSettlementById.mockResolvedValueOnce(null);
    await expect(useCase.execute('missing', 'comp-1')).rejects.toThrow(NotFoundException);

    settlementRepo.findSettlementById.mockResolvedValueOnce({
      id: 'set-1',
      cda_number: '11826001022383',
      settlement_type: 'TIPO_0010_DECLARACION',
      amount_pen: '369.93',
      status: SettlementStatus.GENERADA,
      declaration: {
        dua_number: '118-2026-10-822383',
        shipment_id: 'ship-1',
      },
    });

    const result = await useCase.execute('set-1', 'comp-1');
    expect(result.status).toBe(SettlementStatus.GARANTIZADA);
    expect(result.payable_id).toBe('pur-99');
    expect(prismaMock.nationalPurchase.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          supplier_doc_number: '20131312955',
          total_amount: 369.93,
          status: 'REGISTRADA',
        }),
      }),
    );
    expect(shipmentRepo.updateShipmentStatus).not.toHaveBeenCalled();

    // Si ya fue enviada a CxP (GARANTIZADA con payable:), rechaza reenvío duplicado
    settlementRepo.findSettlementById.mockResolvedValueOnce({
      id: 'set-1',
      status: SettlementStatus.GARANTIZADA,
      voucher_storage_url: 'payable:pur-99',
      bank_operation_number: 'CXP-CDA-1234',
    });
    await expect(useCase.execute('set-1', 'comp-1')).rejects.toThrow(BadRequestException);
  });

  it('PurchasesService.payPurchase al pagar la CxP vinculada marca el CDA PAGADA y otorga CON_LEVANTE en Canal VERDE', async () => {
    const prismaMock: any = {
      nationalPurchase: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'pur-99',
          company_id: 'comp-1',
          purchase_number: 'CXP-CDA-1234',
          supplier_name: 'SUNAT - SUPERINTENDENCIA NACIONAL DE ADUANAS',
          document_serial: 'CDA',
          document_number: '11826001022383',
          total_amount: 369.93,
          paid_amount: 0,
          credit_amount: 0,
          status: 'REGISTRADA',
          items: [],
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      treasuryMovement: {
        create: jest.fn().mockResolvedValue({ id: 'mov-1' }),
      },
      customsSettlement: {
        findMany: jest
          .fn()
          // 1ra llamada: liquidaciones vinculadas a pur-99
          .mockResolvedValueOnce([
            {
              id: 'set-1',
              declaration_id: 'decl-1',
              cda_number: '11826001022383',
              amount_pen: 369.93,
              declaration: {
                id: 'decl-1',
                dua_number: '118-2026-10-822383',
                shipment_id: 'ship-1',
                channel: 'VERDE',
              },
            },
          ])
          // 2da llamada: verificar si todas las liquidaciones de decl-1 están PAGADA
          .mockResolvedValueOnce([{ id: 'set-1', status: 'PAGADA' }]),
        update: jest.fn().mockResolvedValue({}),
      },
      customsShipmentEvent: { create: jest.fn().mockResolvedValue({}) },
      customsShipment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      importOrder: {
        findFirst: jest.fn().mockResolvedValue({ id: 'ord-1', current_stage_index: 8 }),
        update: jest.fn().mockResolvedValue({}),
      },
      importOrderDocument: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (cb: any) => cb(prismaMock)),
    };

    const purchasesService = new PurchasesService(prismaMock);
    const paid = await purchasesService.payPurchase('comp-1', 'pur-99', {
      amount: 369.93,
      paymentMethod: 'TRANSFERENCIA',
      bankName: 'BCP',
      referenceNumber: 'OP-SUNAT-777',
    });

    expect(paid.status).toBe('PAGADA');
    expect(paid.customsSync).toEqual({ syncedCount: 1, levanteGranted: true });
    expect(prismaMock.customsSettlement.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'set-1' },
        data: expect.objectContaining({
          status: 'PAGADA',
          bank_operation_number: 'OP-SUNAT-777',
        }),
      }),
    );
    expect(prismaMock.customsShipment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ship-1', company_id: 'comp-1' },
        data: { status: 'CON_LEVANTE' },
      }),
    );
    expect(prismaMock.importOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ current_stage_index: 10, status: 'CON_LEVANTE' }),
      }),
    );
  });
});
