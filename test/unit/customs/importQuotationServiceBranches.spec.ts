import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ImportQuotationService } from '../../../src/modules/customs/application/services/importQuotationService';

function createPrismaMock() {
  return {
    importQuotation: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({
        id: 'q1',
        company_id: 'c1',
        quotation_number: 'COT-2026-0001',
        title: 'Importación Laptops',
        target_incoterm: 'FOB',
        target_currency: 'USD',
        status: 'EN_NEGOCIACION',
        proformas: [],
        items: [],
      }),
      update: jest.fn().mockResolvedValue({
        id: 'q1',
        company_id: 'c1',
        quotation_number: 'COT-2026-0001',
        title: 'Actualizada',
        target_incoterm: 'CIF',
        target_currency: 'EUR',
        status: 'EN_NEGOCIACION',
        proformas: [],
        items: [],
      }),
    },
    importProforma: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'pf1' }),
      update: jest.fn().mockResolvedValue({ id: 'pf1' }),
      delete: jest.fn().mockResolvedValue({ id: 'pf1' }),
    },
    inventoryProduct: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    incoterm: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    currency: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    port: {
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    $transaction: jest.fn(async (fn: any) =>
      fn({
        importProforma: { update: jest.fn().mockResolvedValue({}) },
        importQuotation: { update: jest.fn().mockResolvedValue({}) },
      }),
    ),
  };
}

describe('ImportQuotationService (ramas completas)', () => {
  it('lista y obtiene cotizaciones enriqueciendo partidas arancelarias desde inventario', async () => {
    const prisma = createPrismaMock();
    prisma.importQuotation.findMany.mockResolvedValueOnce([
      {
        id: 'q1',
        company_id: 'c1',
        quotation_number: 'COT-2026-0001',
        title: 'Laptops',
        target_incoterm: 'FOB',
        target_currency: 'USD',
        status: 'EN_NEGOCIACION',
        items: [{ productId: 'prod1', sku: 'SKU1', description: 'Laptop' }],
        order: { id: 'o1', order_number: 'OC-1', status: 'CONFIRMADA' },
        proformas: [
          {
            id: 'pf1',
            supplier_id: 's1',
            supplier_name: 'Acme',
            supplier_country: 'CN',
            supplier: { contact_name: 'Li', email: 'li@e.com', phone: '123' },
            proforma_number: 'PF-1',
            incoterm: 'FOB',
            origin_port: 'CNSHA',
            currency_code: 'USD',
            total_fob: 1000,
            estimated_freight: 100,
            estimated_insurance: 20,
            total_cif: 1120,
            lead_time_days: 30,
            status: 'EN_EVALUACION',
            document_name: 'pf.pdf',
            items: [{ id: 'pi1', product_id: 'prod1', sku: 'SKU1', description: 'Laptop', quantity: 2, unit_price: 500, total_fob: 1000, unit_code: 'NIU' }],
          },
        ],
      },
    ]);
    prisma.inventoryProduct.findMany.mockResolvedValue([{ id: 'prod1', sku: 'SKU1', hs_code: '8471.30.00.00' }]);
    const svc = new ImportQuotationService(prisma as never);

    const list = await svc.listQuotations('c1', { status: 'EN_NEGOCIACION', search: 'Laptop' });
    expect(list.total).toBe(1);
    expect(list.items[0].items[0].hsCode).toBe('8471300000');
    expect(list.items[0].proformas[0].items[0].hsCode).toBe('8471300000');

    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(svc.getQuotationById('c1', 'missing')).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({
      id: 'q1',
      items: [],
      proformas: [],
    });
    await svc.getQuotationById('c1', 'q1');
  });

  it('crea y actualiza cotizaciones validando incoterm y moneda', async () => {
    const prisma = createPrismaMock();
    const svc = new ImportQuotationService(prisma as never);

    // Incoterm inactivo
    prisma.incoterm.count.mockResolvedValueOnce(1);
    prisma.incoterm.findUnique.mockResolvedValueOnce({ code: 'FOB', is_active: false });
    await expect(svc.createQuotation('c1', { title: 'Test', items: [] } as never)).rejects.toThrow(BadRequestException);

    // Moneda inactiva
    prisma.currency.count.mockResolvedValueOnce(1);
    prisma.currency.findUnique.mockResolvedValueOnce(null);
    await expect(svc.createQuotation('c1', { title: 'Test', items: [] } as never)).rejects.toThrow(BadRequestException);

    // Creación exitosa
    await svc.createQuotation('c1', {
      title: 'Compra 1',
      targetIncoterm: 'cif',
      targetCurrency: 'eur',
      notes: 'Nota',
      items: [{ sku: 'SKU1', description: 'Prod', hsCode: '8471.30' }],
    } as never);

    // Update no encontrada y exitosa
    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateQuotation('c1', 'q1', {} as never)).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1' });
    await svc.updateQuotation('c1', 'q1', {
      title: 'Nuevo título',
      targetIncoterm: 'FOB',
      targetCurrency: 'USD',
      notes: '',
      status: 'EN_NEGOCIACION',
      items: [{ sku: 'SKU2', description: 'Otro' }],
    } as never);
  });

  it('cubre addProforma, updateProforma, getProformaDocument, deleteProforma y awardProforma', async () => {
    const prisma = createPrismaMock();
    const svc = new ImportQuotationService(prisma as never);

    // addProforma errores
    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(svc.addProforma('c1', 'q1', {} as never)).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'ADJUDICADA' });
    await expect(svc.addProforma('c1', 'q1', {} as never)).rejects.toThrow(BadRequestException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'EN_NEGOCIACION' });
    prisma.port.count.mockResolvedValueOnce(1);
    prisma.port.findFirst.mockResolvedValueOnce(null);
    await expect(
      svc.addProforma('c1', 'q1', { proformaNumber: 'PF-1', originPort: 'INVALID', supplierName: 'Acme' } as never),
    ).rejects.toThrow(BadRequestException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'EN_NEGOCIACION' });
    prisma.importProforma.findFirst.mockResolvedValueOnce({ id: 'dup' });
    await expect(
      svc.addProforma('c1', 'q1', { proformaNumber: 'PF-1', supplierName: 'Acme', supplierId: 's1' } as never),
    ).rejects.toThrow(ConflictException);

    // addProforma exitosa calculando FOB desde ítems y heredando hsCode de la cotización
    prisma.importQuotation.findFirst.mockResolvedValueOnce({
      id: 'q1',
      status: 'EN_NEGOCIACION',
      items: [{ sku: 'SKU1', hsCode: '847130' }],
    });
    prisma.importProforma.findFirst.mockResolvedValueOnce(null);
    await svc.addProforma('c1', 'q1', {
      proformaNumber: 'PF-2',
      supplierName: 'Acme',
      totalFob: 0,
      estimatedFreight: 50,
      estimatedInsurance: 10,
      validityDate: '2026-12-31',
      items: [{ sku: 'SKU1', description: 'Laptop', quantity: 2, unitPrice: 100 }],
    } as never);

    // updateProforma errores y éxito
    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateProforma('c1', 'q1', 'pf1', {} as never)).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'ADJUDICADA' });
    await expect(svc.updateProforma('c1', 'q1', 'pf1', {} as never)).rejects.toThrow(BadRequestException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'EN_NEGOCIACION' });
    prisma.importProforma.findFirst.mockResolvedValueOnce(null);
    await expect(svc.updateProforma('c1', 'q1', 'pf1', {} as never)).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'EN_NEGOCIACION' });
    prisma.importProforma.findFirst.mockResolvedValueOnce({ id: 'pf1', status: 'GANADORA' });
    await expect(svc.updateProforma('c1', 'q1', 'pf1', {} as never)).rejects.toThrow(BadRequestException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'EN_NEGOCIACION' });
    prisma.importProforma.findFirst
      .mockResolvedValueOnce({ id: 'pf1', status: 'EN_EVALUACION', total_fob: 100, estimated_freight: 10, estimated_insurance: 5 })
      .mockResolvedValueOnce({ id: 'pf2' });
    await expect(
      svc.updateProforma('c1', 'q1', 'pf1', { proformaNumber: 'PF-2', supplierId: 's1' } as never),
    ).rejects.toThrow(ConflictException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'EN_NEGOCIACION', items: [] });
    prisma.importProforma.findFirst
      .mockResolvedValueOnce({ id: 'pf1', status: 'EN_EVALUACION', total_fob: 100, estimated_freight: 10, estimated_insurance: 5 })
      .mockResolvedValueOnce(null);
    await svc.updateProforma('c1', 'q1', 'pf1', {
      supplierId: 's1',
      supplierName: 'Acme 2',
      supplierCountry: 'us',
      proformaNumber: 'PF-3',
      incoterm: 'cif',
      originPort: null,
      currencyCode: 'usd',
      estimatedFreight: 20,
      estimatedInsurance: 5,
      leadTimeDays: 15,
      paymentTerms: 'NET 30',
      validityDate: '2026-12-31',
      notes: 'ok',
      rejectionReason: '',
      documentData: 'data:application/pdf;base64,JVBERi0=',
      items: [{ description: 'Item', quantity: 1, unitPrice: 200 }],
    } as never);

    // getProformaDocument
    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(svc.getProformaDocument('c1', 'q1', 'pf1')).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1' });
    prisma.importProforma.findFirst.mockResolvedValueOnce(null);
    await expect(svc.getProformaDocument('c1', 'q1', 'pf1')).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1' });
    prisma.importProforma.findFirst.mockResolvedValueOnce({
      id: 'pf1',
      document_name: 'pf.pdf',
      document_mime_type: 'application/pdf',
      document_data: 'data:application/pdf;base64,SG9sYQ==',
    });
    const doc = await svc.getProformaDocument('c1', 'q1', 'pf1');
    expect(doc.buffer.toString()).toBe('Hola');

    // deleteProforma
    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(svc.deleteProforma('c1', 'q1', 'pf1')).rejects.toThrow(NotFoundException);
    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'ADJUDICADA' });
    await expect(svc.deleteProforma('c1', 'q1', 'pf1')).rejects.toThrow(BadRequestException);
    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'EN_NEGOCIACION' });
    await expect(svc.deleteProforma('c1', 'q1', 'pf1')).resolves.toEqual({ success: true });

    // awardProforma
    await expect(svc.awardProforma('c1', 'q1', 'pf1', '')).rejects.toThrow(BadRequestException);
    await expect(svc.awardProforma('c1', 'q1', 'pf1', 'x'.repeat(251))).rejects.toThrow(BadRequestException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(svc.awardProforma('c1', 'q1', 'pf1', 'Mejor precio')).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'ADJUDICADA', proformas: [] });
    await expect(svc.awardProforma('c1', 'q1', 'pf1', 'Mejor precio')).rejects.toThrow(ConflictException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'EN_NEGOCIACION', proformas: [] });
    await expect(svc.awardProforma('c1', 'q1', 'pf1', 'Mejor precio')).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({
      id: 'q1',
      status: 'EN_NEGOCIACION',
      proformas: [{ id: 'pf1' }, { id: 'pf2', rejection_reason: null }],
    });
    const awarded = await svc.awardProforma('c1', 'q1', 'pf1', 'Mejor precio');
    expect(awarded.awardedProformaId).toBe('pf1');
  });
});
