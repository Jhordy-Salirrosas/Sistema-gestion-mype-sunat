import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PurchasesService } from '../../../src/modules/purchases/application/services/purchasesService';

const purchase = { id: 'p1', company_id: 'c1', supplier_name: 'Proveedor', total_amount: 118, credit_amount: 0, paid_amount: 0, status: 'REGISTRADA', items: [] };
function setup() {
  const prisma: any = {
    $transaction: jest.fn(async (cb: any) => cb(prisma)),
    $queryRaw: jest.fn().mockResolvedValue([{ max_seq: 0 }]),
    nationalPurchase: { findFirst: jest.fn().mockResolvedValue(purchase), update: jest.fn().mockResolvedValue({}), findUnique: jest.fn().mockResolvedValue(purchase) },
    supplierCreditNote: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(async ({ data }: any) => ({ id: 'n1', ...data })), findMany: jest.fn().mockResolvedValue([]) },
    accountingRule: { findMany: jest.fn().mockResolvedValue([{ line_order: 1, account_code: '601' }, { line_order: 2, account_code: '40111' }, { line_order: 3, account_code: '421' }]) },
  };
  const accounting = { execute: jest.fn().mockResolvedValue({}) };
  return { prisma, accounting, service: new PurchasesService(prisma as never, accounting as never) };
}

describe('PurchasesService - nota de crédito proveedor', () => {
  it('crea nota, reduce CxP y genera reverso contable', async () => {
    const { prisma, accounting, service } = setup();
    const r = await service.createSupplierCreditNote('c1', 'p1', { amount: 59, reason: 'Faltante' });
    expect(r.note.amount).toBe(59);
    expect(prisma.nationalPurchase.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ credit_amount: 59, status: 'PAGO_PARCIAL' }) }));
    expect(accounting.execute).toHaveBeenCalledWith(expect.objectContaining({ sourceModule: 'SUPPLIER_CREDIT_NOTE' }));
  });

  it('rechaza importe mayor al saldo', async () => {
    const { service } = setup();
    await expect(service.createSupplierCreditNote('c1', 'p1', { amount: 119, reason: 'Faltante' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lista notas y rechaza compra inexistente, anulada o sin motivo', async () => {
    const { prisma, service } = setup();
    await expect(service.listSupplierCreditNotes('c1', 'p1')).resolves.toEqual([]);
    const noExiste = setup(); noExiste.prisma.nationalPurchase.findFirst.mockResolvedValue(null);
    await expect(noExiste.service.createSupplierCreditNote('c1', 'p1', { amount: 10, reason: 'X' })).rejects.toBeInstanceOf(NotFoundException);
    const anulada = setup(); anulada.prisma.nationalPurchase.findFirst.mockResolvedValue({ ...purchase, status: 'ANULADA' });
    await expect(anulada.service.createSupplierCreditNote('c1', 'p1', { amount: 10, reason: 'X' })).rejects.toThrow('anulada');
    await expect(service.createSupplierCreditNote('c1', 'p1', { amount: 10, reason: '  ' })).rejects.toThrow('motivo');
  });

  it('marca PAGADA si la nota cubre todo el saldo', async () => {
    const { prisma, service } = setup();
    await service.createSupplierCreditNote('c1', 'p1', { amount: 118, reason: 'Devolución' });
    expect(prisma.nationalPurchase.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'PAGADA', credit_amount: 118 }) }));
  });

  it('funciona sin contabilidad configurada', async () => {
    const prisma: any = {
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
      $queryRaw: jest.fn().mockResolvedValue([{ max_seq: 0 }]),
      nationalPurchase: { findFirst: jest.fn().mockResolvedValue(purchase), update: jest.fn(), findUnique: jest.fn().mockResolvedValue(purchase) },
      supplierCreditNote: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(async ({ data }: any) => ({ id: 'n1', ...data })) },
    };
    const service = new PurchasesService(prisma as never);
    await expect(service.createSupplierCreditNote('c1', 'p1', { amount: 10, reason: 'Descuento' })).resolves.toHaveProperty('note');
  });

  it('continúa la secuencia numérica de notas después de 9999', async () => {
    const { prisma, service } = setup();
    prisma.$queryRaw.mockResolvedValue([{ max_seq: 10000 }]);
    const r = await service.createSupplierCreditNote('c1', 'p1', { amount: 10, reason: 'Ajuste', issueDate: '2026-11-15' });
    expect(r.note.note_number).toBe('NCC-2026-10001');
    expect(prisma.supplierCreditNote.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ note_number: 'NCC-2026-10001' }),
    }));
  });
});
