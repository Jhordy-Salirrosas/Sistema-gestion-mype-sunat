import { ConflictException, NotFoundException } from '@nestjs/common';
import { ImportQuotationService } from '../../../src/modules/customs/application/services/importQuotationService';

describe('CP-IMP-03 | Adjudicar Proforma Ganadora', () => {
  const companyId = 'c1';
  let prisma: any;
  let service: ImportQuotationService;

  beforeEach(() => {
    prisma = {
      importQuotation: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      importProforma: {
        update: jest.fn(),
      },
      importOrder: {
        count: jest.fn(),
        create: jest.fn(),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    service = new ImportQuotationService(prisma);
  });

  it('CP-IMP-03-01 | Escenario principal: adjudica la proforma ganadora, descarta competidoras y genera OC internacional', async () => {
    prisma.importQuotation.findFirst.mockResolvedValue({
      id: 'q1',
      company_id: companyId,
      quotation_number: 'COT-2026-0001',
      status: 'EN_NEGOCIACION',
      proformas: [
        {
          id: 'p-winner',
          supplier_id: 'sup-1',
          supplier_name: 'Foshan Ceramics',
          supplier_country: 'CN',
          incoterm: 'FOB',
          currency_code: 'USD',
          origin_port: 'NINGBO',
          proforma_number: 'PI-WIN-01',
          total_fob: 7000,
          estimated_freight: 1500,
          estimated_insurance: 400,
          total_cif: 8900,
          items: [
            {
              product_id: 'prod-1',
              sku: 'PORC-6060',
              description: 'Porcelanato 60x60',
              quantity: 500,
              unit_price: 14,
              total_fob: 7000,
              unit_code: 'NIU',
              hs_code: '6907210000',
            },
          ],
        },
        { id: 'p-loser', supplier_name: 'Guangdong Tiles', rejection_reason: null, items: [] },
      ],
    });
    prisma.importProforma.update.mockResolvedValue({});
    prisma.importQuotation.update.mockResolvedValue({});
    prisma.importOrder.count.mockResolvedValue(5);
    prisma.importOrder.create.mockResolvedValue({
      id: 'order-10',
      order_number: 'OC-2026-0006',
      total_fob: 7000,
      supplier_name: 'Foshan Ceramics',
    });

    const result = await service.awardProforma(
      companyId,
      'q1',
      'p-winner',
      'Entrega inmediata y mejores condiciones',
    );

    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.importProforma.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p-winner' }, data: { status: 'GANADORA' } }),
    );
    expect(prisma.importProforma.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'p-loser' },
        data: expect.objectContaining({ status: 'DESCARTADA_EN_CARTERA' }),
      }),
    );
    expect(result.awardedProformaId).toBe('p-winner');
    expect(result.pendingOrderRegistration).toBe(true);
    expect(result.generatedOrder).toBeNull();
  });

  it('CP-IMP-03-02 | Escenario de error: rechaza adjudicación si la cotización no existe o ya fue adjudicada', async () => {
    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(service.awardProforma(companyId, 'q-none', 'p1', 'Motivo')).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({
      id: 'q1',
      status: 'ADJUDICADA',
      proformas: [],
    });
    await expect(service.awardProforma(companyId, 'q1', 'p1', 'Motivo')).rejects.toThrow(ConflictException);
  });
});
