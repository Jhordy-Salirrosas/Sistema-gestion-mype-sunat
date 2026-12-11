import { UnauthorizedException } from '@nestjs/common';
import { InventoryPurchasesController } from '../../../src/modules/inventory/infrastructure/controllers/inventoryPurchasesController';

describe('InventoryPurchasesController (Compras Nacionales)', () => {
  const companyId = 'comp-100';
  let controller: InventoryPurchasesController;
  let mockPurchaseService: any;

  beforeEach(() => {
    mockPurchaseService = {
      createPurchase: jest.fn().mockResolvedValue({ id: 'pur-1' }),
      listPurchases: jest.fn().mockResolvedValue([
        {
          id: 'pur-1',
          purchase_number: 'COM-001',
          supplier_doc_number: '20601234567',
          supplier_name: 'Tech SAC',
          document_type_code: '01',
          document_serial: 'F001',
          document_number: '0001',
          issue_date: new Date('2026-05-01'),
          warehouse_code: 'ALM-01',
          net_amount: 1000,
          igv_amount: 180,
          total_amount: 1180,
          status: 'REGISTRADA',
          notes: 'Compra',
          responsible: 'carlos',
          items: [
            {
              id: 'it-1',
              sku: 'LAP-001',
              description: 'Laptop',
              quantity: 1,
              unit_cost: 1000,
              subtotal: 1000,
              igv_amount: 180,
              total_amount: 1180,
            },
          ],
        },
      ]),
      payPurchase: jest.fn().mockResolvedValue({ id: 'pur-1', status: 'PAGADA', amount: 1180 }),
      listPayments: jest.fn().mockResolvedValue([]),
      listPayables: jest.fn().mockResolvedValue([]),
      getPurchaseById: jest.fn().mockResolvedValue({
        id: 'pur-1',
        purchase_number: 'COM-001',
        supplier_doc_number: '20601234567',
        supplier_name: 'Tech SAC',
        document_type_code: '01',
        document_serial: 'F001',
        document_number: '0001',
        issue_date: new Date('2026-05-01'),
        warehouse_code: 'ALM-01',
        net_amount: 1000,
        igv_amount: 180,
        total_amount: 1180,
        status: 'REGISTRADA',
        notes: 'Compra',
        responsible: 'carlos',
        items: [],
      }),
    };
    controller = new InventoryPurchasesController(mockPurchaseService);
  });

  it('valida companyId requerido', async () => {
    await expect(controller.createPurchase({} as any, undefined)).rejects.toThrow(UnauthorizedException);
    await expect(controller.listPurchases(undefined)).rejects.toThrow(UnauthorizedException);
    await expect(controller.getPurchaseById('1', undefined)).rejects.toThrow(UnauthorizedException);
    await expect(controller.payPurchase('1', {}, undefined)).rejects.toThrow(UnauthorizedException);
    await expect(controller.listPayments('1', undefined)).rejects.toThrow(UnauthorizedException);
    await expect(controller.listPayables(undefined)).rejects.toThrow(UnauthorizedException);
  });

  it('crea, lista y obtiene compras por ID', async () => {
    const created = await controller.createPurchase({} as any, companyId);
    expect(created.id).toBe('pur-1');

    const list = await controller.listPurchases(companyId);
    expect(list.total).toBe(1);
    expect(list.items[0].purchaseNumber).toBe('COM-001');

    const item = await controller.getPurchaseById('pur-1', companyId);
    expect(item.id).toBe('pur-1');

    const pago = await controller.payPurchase('pur-1', { paymentMethod: 'TRANSFERENCIA' }, companyId);
    expect(pago.status).toBe('PAGADA');

    await expect(controller.listPayments('pur-1', companyId)).resolves.toEqual([]);
    await expect(controller.listPayables(companyId)).resolves.toEqual([]);
  });
});
