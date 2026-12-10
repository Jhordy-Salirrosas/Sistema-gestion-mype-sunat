import { UnauthorizedException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ImportQuotationController } from '../../../src/modules/customs/infrastructure/controllers/importQuotationController';
import { ImportQuotationService } from '../../../src/modules/customs/application/services/importQuotationService';
import {
  CreateImportQuotationDto,
  AddProformaDto,
  AwardProformaDto,
} from '../../../src/modules/customs/application/dto/importQuotationDto';

describe('ImportQuotationController', () => {
  let controller: ImportQuotationController;
  let service: Partial<jest.Mocked<ImportQuotationService>>;

  beforeEach(() => {
    service = {
      createQuotation: jest.fn().mockResolvedValue({ id: 'q1' } as any),
      listQuotations: jest.fn().mockResolvedValue({ total: 1, items: [] } as any),
      getQuotationById: jest.fn().mockResolvedValue({ id: 'q1' } as any),
      updateQuotation: jest.fn().mockResolvedValue({ id: 'q1' } as any),
      addProforma: jest.fn().mockResolvedValue({ id: 'p1' } as any),
      updateProforma: jest.fn().mockResolvedValue({ id: 'p1' } as any),
      deleteProforma: jest.fn().mockResolvedValue({ success: true } as any),
      awardProforma: jest.fn().mockResolvedValue({ quotationId: 'q1', awardedProformaId: 'p1' } as any),
    };
    controller = new ImportQuotationController(service as ImportQuotationService);
  });

  describe('createQuotation', () => {
    it('crea cotización cuando se provee companyId', async () => {
      const dto = { title: 'Lote Test', targetIncoterm: 'FOB', targetCurrency: 'USD' };
      const res = await controller.createQuotation('company-1', dto as any);
      expect(service.createQuotation).toHaveBeenCalledWith('company-1', dto);
      expect(res).toEqual({ id: 'q1' });
    });

    it('falla con UnauthorizedException si no hay companyId', async () => {
      await expect(controller.createQuotation(undefined, {} as any)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('listQuotations', () => {
    it('delega al servicio listQuotations', async () => {
      const res = await controller.listQuotations('company-1', 'EN_NEGOCIACION', 'filtro');
      expect(service.listQuotations).toHaveBeenCalledWith('company-1', {
        status: 'EN_NEGOCIACION',
        search: 'filtro',
      });
      expect(res.total).toBe(1);
    });
  });

  describe('getQuotationById', () => {
    it('obtiene cotización por id', async () => {
      const res = await controller.getQuotationById('q1', 'company-1');
      expect(service.getQuotationById).toHaveBeenCalledWith('company-1', 'q1');
      expect(res).toEqual({ id: 'q1' });
    });
  });

  describe('updateQuotation', () => {
    it('actualiza cotización', async () => {
      const dto = { title: 'Nuevo' };
      const res = await controller.updateQuotation('q1', 'company-1', dto as any);
      expect(service.updateQuotation).toHaveBeenCalledWith('company-1', 'q1', dto);
      expect(res).toEqual({ id: 'q1' });
    });
  });

  describe('proforma management', () => {
    it('añade proforma', async () => {
      const dto = { supplierName: 'S1', proformaNumber: 'P1', totalFob: 1000 };
      const res = await controller.addProforma('q1', 'company-1', dto as any);
      expect(service.addProforma).toHaveBeenCalledWith('company-1', 'q1', dto);
      expect(res).toEqual({ id: 'p1' });
    });

    it('actualiza proforma', async () => {
      const dto = { totalFob: 1200 };
      const res = await controller.updateProforma('q1', 'p1', 'company-1', dto as any);
      expect(service.updateProforma).toHaveBeenCalledWith('company-1', 'q1', 'p1', dto);
      expect(res).toEqual({ id: 'p1' });
    });

    it('elimina proforma', async () => {
      const res = await controller.deleteProforma('q1', 'p1', 'company-1');
      expect(service.deleteProforma).toHaveBeenCalledWith('company-1', 'q1', 'p1');
      expect(res.success).toBe(true);
    });

    it('adjudica proforma', async () => {
      const res = await controller.awardProforma('q1', 'p1', 'company-1', {
        reason: 'Mejor plazo de entrega',
      });
      expect(service.awardProforma).toHaveBeenCalledWith(
        'company-1',
        'q1',
        'p1',
        'Mejor plazo de entrega',
      );
      expect(res.awardedProformaId).toBe('p1');
    });
  });

  describe('CreateImportQuotationDto validation', () => {
    it('rechaza título > 100 caracteres o campos faltantes', async () => {
      const dtoTooLong = plainToInstance(CreateImportQuotationDto, {
        title: 'X'.repeat(101),
        targetIncoterm: 'FOB',
        targetCurrency: 'USD',
        notes: 'Especificaciones',
        items: [{ description: 'Item', quantity: 10, targetPrice: 50 }],
      });
      const longErrors = await validate(dtoTooLong);
      expect(longErrors.some((e) => e.property === 'title')).toBe(true);

      const dtoIncomplete = plainToInstance(CreateImportQuotationDto, {
        title: 'Lote válido',
      });
      const incompleteErrors = await validate(dtoIncomplete);
      const props = incompleteErrors.map((e) => e.property);
      expect(props).toEqual(
        expect.arrayContaining(['targetIncoterm', 'targetCurrency', 'notes', 'items']),
      );
    });

    it('acepta negociación completa con título <= 100 caracteres', async () => {
      const dtoValid = plainToInstance(CreateImportQuotationDto, {
        title: 'A'.repeat(100),
        targetIncoterm: 'FOB',
        targetCurrency: 'USD',
        notes: 'Norma ISO y empaque paletizado',
        items: [{ description: 'Porcelanato 60x60', quantity: 500, targetPrice: 12.5 }],
      });
      const errors = await validate(dtoValid);
      expect(errors).toHaveLength(0);
    });

    it('rechaza notas > 150 caracteres o cantidades/precios negativos', async () => {
      const dtoInvalid = plainToInstance(CreateImportQuotationDto, {
        title: 'Lote válido',
        targetIncoterm: 'FOB',
        targetCurrency: 'USD',
        notes: 'N'.repeat(151),
        items: [{ description: 'Item', quantity: -5, targetPrice: -10 }],
      });
      const errors = await validate(dtoInvalid);
      expect(errors.some((e) => e.property === 'notes')).toBe(true);
      expect(errors.some((e) => e.property === 'items')).toBe(true);
    });

    it('rechaza AddProformaDto sin precio unitario > 0 o sin ítems', async () => {
      const dtoInvalid = plainToInstance(AddProformaDto, {
        supplierName: 'Proveedor',
        proformaNumber: 'PI 01*',
        incoterm: 'FOB',
        originPort: '   ',
        leadTimeDays: 0,
        paymentTerms: '30',
        notes: '   ',
        totalFob: 0,
        items: [{ description: 'Item', quantity: 10, unitPrice: 0 }],
      });
      const errors = await validate(dtoInvalid);
      expect(errors.some((e) => e.property === 'proformaNumber')).toBe(true);
      expect(errors.some((e) => e.property === 'originPort')).toBe(true);
      expect(errors.some((e) => e.property === 'leadTimeDays')).toBe(true);
      expect(errors.some((e) => e.property === 'paymentTerms')).toBe(true);
      expect(errors.some((e) => e.property === 'notes')).toBe(true);
      expect(errors.some((e) => e.property === 'totalFob')).toBe(true);
      expect(errors.some((e) => e.property === 'items')).toBe(true);
    });

    it('acepta AddProformaDto completo y válido con documento adjunto', async () => {
      const dtoValid = plainToInstance(AddProformaDto, {
        supplierName: 'Proveedor Exterior S.A.',
        proformaNumber: 'PI-2026-001',
        incoterm: 'FOB',
        originPort: 'Shanghai',
        currencyCode: 'USD',
        leadTimeDays: 30,
        paymentTerms: '30% adelanto + 70% contra BL',
        notes: 'Empaque en pallets certificados ISPM-15',
        totalFob: 425,
        estimatedFreight: 80,
        estimatedInsurance: 15,
        documentName: 'proforma-shanghai.pdf',
        documentMimeType: 'application/pdf',
        documentSizeBytes: 1024,
        documentData: 'data:application/pdf;base64,JVBERi0xLjQ=',
        items: [{ sku: 'PIN-01', description: 'Pintura Esmalte', quantity: 100, unitPrice: 4.25 }],
      });
      const errors = await validate(dtoValid);
      expect(errors).toHaveLength(0);

      const awardInvalid = plainToInstance(AwardProformaDto, { reason: '   ' });
      expect(await validate(awardInvalid)).not.toHaveLength(0);

      const awardTooLong = plainToInstance(AwardProformaDto, { reason: 'R'.repeat(251) });
      expect(await validate(awardTooLong)).not.toHaveLength(0);

      const awardValid = plainToInstance(AwardProformaDto, {
        reason: 'Mejor equilibrio entre tiempo de entrega y condiciones de pago.',
      });
      expect(await validate(awardValid)).toHaveLength(0);
    });

    it('rechaza montos desbordados o exceso de decimales en AddProformaDto y CreateImportQuotationDto', async () => {
      const dtoOverflowProforma = plainToInstance(AddProformaDto, {
        supplierName: 'Proveedor Exterior S.A.',
        proformaNumber: 'PI-2026-002',
        incoterm: 'FOB',
        originPort: 'Shanghai',
        currencyCode: 'USD',
        leadTimeDays: 30,
        paymentTerms: '30% adelanto + 70% contra BL',
        notes: 'Validación numérica',
        totalFob: 9999999999999,
        estimatedFreight: 3333333333333,
        estimatedInsurance: 12.345,
        items: [{ description: 'Item', quantity: 10, unitPrice: 4.25 }],
      });
      const proformaErrors = await validate(dtoOverflowProforma);
      expect(proformaErrors.some((e) => e.property === 'totalFob')).toBe(true);
      expect(proformaErrors.some((e) => e.property === 'estimatedFreight')).toBe(true);
      expect(proformaErrors.some((e) => e.property === 'estimatedInsurance')).toBe(true);

      const dtoOverflowQuotation = plainToInstance(CreateImportQuotationDto, {
        title: 'Lote válido',
        targetIncoterm: 'FOB',
        targetCurrency: 'USD',
        notes: 'Notas técnicas',
        items: [{ description: 'Item', quantity: 999999999, targetPrice: 999999999 }],
      });
      const quotationErrors = await validate(dtoOverflowQuotation);
      expect(quotationErrors.some((e) => e.property === 'items')).toBe(true);

      const dtoInvalidHs = plainToInstance(CreateImportQuotationDto, {
        title: 'Lote válido',
        targetIncoterm: 'FOB',
        targetCurrency: 'USD',
        notes: 'Notas técnicas',
        items: [{ description: 'Item', quantity: 10, targetPrice: 5, hsCode: '12345' }],
      });
      const hsErrors = await validate(dtoInvalidHs);
      expect(hsErrors.some((e) => e.property === 'items')).toBe(true);
    });
  });
});
