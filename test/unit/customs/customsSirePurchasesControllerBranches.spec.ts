import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { CustomsSirePurchasesController } from '../../../src/modules/customs/infrastructure/controllers/customsSirePurchasesController';

describe('CustomsSirePurchasesController (ramas completas)', () => {
  const createDeps = () => ({
    customsRepository: {
      findDeclarationsByCompany: jest.fn().mockResolvedValue([]),
    },
    prisma: {
      company: { findUnique: jest.fn().mockResolvedValue({ ruc: '20601234567', legal_name: 'Demo SAC' }) },
      sireProposal: { findMany: jest.fn().mockResolvedValue([]) },
      nationalPurchase: { findMany: jest.fn().mockResolvedValue([]) },
      inventoryMovement: { findMany: jest.fn().mockResolvedValue([]) },
    },
  });

  it('cubre exportSirePurchases y getSirePurchasesRecords', async () => {
    const { customsRepository, prisma } = createDeps();
    const ctrl = new CustomsSirePurchasesController(customsRepository as never, prisma as never);

    await expect(ctrl.exportSirePurchases(undefined)).rejects.toThrow(UnauthorizedException);
    prisma.company.findUnique.mockResolvedValueOnce(null);
    await expect(ctrl.exportSirePurchases('c1')).rejects.toThrow(NotFoundException);

    customsRepository.findDeclarationsByCompany.mockResolvedValueOnce([
      { id: 'd12345678', duaNumber: '118-2026-10-000123', numerationDate: new Date('2026-10-10'), cifValuePen: 1000, totalCustomsTaxesPen: 180 },
      { duaNumber: '', cifValuePen: 0, totalCustomsTaxesPen: 0 },
    ]);
    const exported = await ctrl.exportSirePurchases('c1', '2026', '10');
    expect(exported.recordsCount).toBe(2);

    await expect(ctrl.getSirePurchasesRecords(undefined)).rejects.toThrow(UnauthorizedException);
    customsRepository.findDeclarationsByCompany.mockResolvedValueOnce([
      { id: 'd12345678', duaNumber: '118-2026-10-000123', numerationDate: new Date('2026-10-10'), cifValuePen: 500, totalCustomsTaxesPen: 90 },
      { duaNumber: '', cifValuePen: 0, totalCustomsTaxesPen: 0 },
    ]);
    const records = await ctrl.getSirePurchasesRecords('c1');
    expect(records).toHaveLength(2);
  });

  it('cubre getSireRceKardexReconciliation en todos los estados (CONCILIADO, DISCREPANCIA, SOLO_EN_KARDEX, SOLO_EN_SIRE)', async () => {
    const { customsRepository, prisma } = createDeps();
    const ctrl = new CustomsSirePurchasesController(customsRepository as never, prisma as never);

    await expect(ctrl.getSireRceKardexReconciliation(undefined)).rejects.toThrow(UnauthorizedException);

    // Caso vacío (matchRate = 100)
    const empty = await ctrl.getSireRceKardexReconciliation('c1', '202610');
    expect(empty.summary.matchRate).toBe(100);

    // Caso mixto con nacionales, importaciones y propuestas solo en SIRE
    prisma.sireProposal.findMany.mockResolvedValueOnce([
      { id: 'sp1', document_type: '01', series: 'F001', correlative: '0001', taxable_base: 100, total_amount: 118, emitter_ruc: '201', emitter_legal_name: 'Prov 1', issue_date: new Date('2026-10-01') },
      { id: 'sp2', document_type: '50', series: '118', correlative: '000123', taxable_base: 1000, total_amount: 1500, emitter_ruc: 'SUNAT', emitter_legal_name: 'Aduana', issue_date: new Date('2026-10-02') },
      { id: 'sp3', document_type: '01', series: 'F009', correlative: '999', taxable_base: 50, total_amount: 59, emitter_ruc: '202', emitter_legal_name: null, issue_date: new Date('2026-10-03') },
      { id: 'sp4', document_type: '52', series: '118', correlative: '888', taxable_base: 200, total_amount: 200, emitter_ruc: '203', emitter_legal_name: 'Aduana 2', issue_date: new Date('2026-10-04') },
    ]);
    prisma.nationalPurchase.findMany.mockResolvedValueOnce([
      { id: 'np1', document_type_code: '01', document_serial: 'F001', document_number: '1', supplier_doc_number: '201', supplier_name: 'Prov 1', issue_date: new Date('2026-10-01'), net_amount: 100, total_amount: 118 },
      { id: 'np2', document_type_code: '01', document_serial: 'F002', document_number: '2', supplier_doc_number: '204', supplier_name: 'Prov 2', issue_date: new Date('2026-10-02'), net_amount: 200, total_amount: 236 },
    ]);
    customsRepository.findDeclarationsByCompany.mockResolvedValueOnce([
      { id: 'd1', duaNumber: '118-2026-10-000123', numerationDate: new Date('2026-10-02'), cifValuePen: 1000, totalCustomsTaxesPen: 180 },
      { id: 'd2', duaNumber: '', cifValuePen: 0, totalCustomsTaxesPen: 0 },
    ]);
    prisma.inventoryMovement.findMany.mockResolvedValueOnce([
      { document_serial: 'F001', document_number: '1', source_reference_id: '' },
      { document_serial: '118', document_number: '000123', source_reference_id: 'd1' },
    ]);

    const rec = await ctrl.getSireRceKardexReconciliation('c1');
    expect(rec.summary.matchedCount).toBe(1);
    expect(rec.summary.discrepancyCount).toBe(1);
    expect(rec.summary.pendingKardexCount).toBe(2);
    expect(rec.summary.pendingSireCount).toBe(2);
  });
});
