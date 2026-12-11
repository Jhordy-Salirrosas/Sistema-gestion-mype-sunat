import { BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ImportQuotationService } from '../../../src/modules/customs/application/services/importQuotationService';
import { ImportQuotationController } from '../../../src/modules/customs/infrastructure/controllers/importQuotationController';

describe('CP-IMP-02 | Gestionar Cotizaciones y Proformas (RFQ)', () => {
  const companyId = 'c1';
  let prisma: any;
  let service: ImportQuotationService;
  let controller: ImportQuotationController;

  beforeEach(() => {
    prisma = {
      importQuotation: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
      importProforma: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      importOrder: {
        count: jest.fn(),
        create: jest.fn(),
      },
      inventoryProduct: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    service = new ImportQuotationService(prisma);
    controller = new ImportQuotationController(service);
  });

  it('CP-IMP-02-01 | Escenario principal: crea mesa RFQ y lista cotizaciones filtradas por estado y búsqueda', async () => {
    prisma.importQuotation.count.mockResolvedValue(0);
    prisma.importQuotation.create.mockImplementation(({ data }: any) => ({
      id: 'q1',
      ...data,
      proformas: [],
      created_at: new Date(),
      updated_at: new Date(),
    }));

    const created = await controller.createQuotation(companyId, {
      title: 'Importación Pinturas',
      targetIncoterm: 'FOB',
      targetCurrency: 'USD',
      items: [{ sku: 'PIN-01', description: 'Pintura Galón', quantity: 100 }],
    } as any);
    expect(created.quotationNumber).toBe('COT-2026-0001');

    prisma.importQuotation.findMany.mockResolvedValue([
      {
        id: 'q1',
        company_id: companyId,
        quotation_number: 'COT-2026-0001',
        title: 'Importación Pinturas',
        target_incoterm: 'FOB',
        target_currency: 'USD',
        status: 'EN_NEGOCIACION',
        awarded_proforma_id: null,
        notes: null,
        items: [{ sku: 'PIN-01', quantity: 100 }],
        proformas: [],
        order: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    const list = await service.listQuotations(companyId, { status: 'EN_NEGOCIACION', search: 'Pinturas' });
    expect(list.total).toBe(1);
    expect(list.items[0].quotationNumber).toBe('COT-2026-0001');
  });

  it('CP-IMP-02-02 | Escenario alternativo: añade proforma calculando total FOB y CIF desde ítems', async () => {
    prisma.importQuotation.findFirst.mockResolvedValue({
      id: 'q1',
      company_id: companyId,
      status: 'EN_NEGOCIACION',
    });
    prisma.importProforma.create.mockImplementation(({ data }: any) => ({
      id: 'prof-1',
      ...data,
    }));

    const proforma = await service.addProforma(companyId, 'q1', {
      supplierName: 'Foshan Ceramics Co.',
      supplierCountry: 'CN',
      proformaNumber: 'PI-2026-88',
      incoterm: 'fob',
      totalFob: 0,
      estimatedFreight: 1200,
      estimatedInsurance: 300,
      items: [
        { description: 'Porcelanato', quantity: 100, unitPrice: 10 },
        { description: 'Pegamento', quantity: 50, unitPrice: 4 },
      ],
    });

    expect(proforma.total_fob).toBe(1200);
    expect(proforma.total_cif).toBe(2700);
  });

  it('CP-IMP-02-03 | Escenario de error: rechaza proforma duplicada (409), en cotización adjudicada (400) o sin companyId (401)', async () => {
    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.addProforma(companyId, 'q-missing', { supplierName: 'S', proformaNumber: '1', totalFob: 100 } as any),
    ).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'ADJUDICADA' });
    await expect(
      service.addProforma(companyId, 'q1', { supplierName: 'S', proformaNumber: '1', totalFob: 100 } as any),
    ).rejects.toThrow(BadRequestException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', company_id: companyId, status: 'EN_NEGOCIACION' });
    prisma.importProforma.findFirst.mockResolvedValueOnce({ id: 'dup-1', proforma_number: 'PI-2026-88' });
    await expect(
      service.addProforma(companyId, 'q1', { supplierName: 'Foshan', proformaNumber: 'PI-2026-88', totalFob: 100 } as any),
    ).rejects.toMatchObject({ status: 409 });

    await expect(controller.listQuotations(undefined)).rejects.toThrow(UnauthorizedException);
  });
});
