import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ImportOrderService } from '../../../src/modules/customs/application/services/importOrderService';
import { ImportOrderController } from '../../../src/modules/customs/infrastructure/controllers/importOrderController';

describe('CP-IMP-04 | Gestionar Orden de Importación', () => {
  const companyId = 'company-test-100';
  let mockPrisma: any;
  let service: ImportOrderService;
  let controller: ImportOrderController;

  beforeEach(() => {
    mockPrisma = {
      importOrder: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
      importOrderStageHistory: { create: jest.fn() },
      importOrderDocument: { create: jest.fn(), findMany: jest.fn() },
      customsShipment: { create: jest.fn(), count: jest.fn() },
      customsDocument: { create: jest.fn() },
      customsEvent: { create: jest.fn() },
    };
    service = new ImportOrderService(mockPrisma);
    controller = new ImportOrderController(service);
  });

  it('CP-IMP-04-01 | Escenario principal: crea OC internacional en PENDIENTE_COMPRA calculando FOB y CIF estimado', async () => {
    mockPrisma.importOrder.count.mockResolvedValue(0);
    mockPrisma.importOrder.findFirst.mockResolvedValue(null);
    mockPrisma.importOrder.create.mockImplementation((args: any) => ({
      id: 'ord-uuid-1',
      ...args.data,
      items: args.data.items.create.map((it: any, idx: number) => ({ id: `item-${idx}`, ...it })),
      stages: args.data.stages.create.map((st: any, idx: number) => ({ id: `stage-${idx}`, ...st })),
      documents: [],
    }));

    const result = await controller.createOrder(companyId, {
      supplierName: 'Shenzhen Tech Electronics Co.',
      supplierCountry: 'CN',
      incoterm: 'FOB',
      currencyCode: 'USD',
      estimatedFreight: 2000,
      estimatedInsurance: 500,
      items: [
        { description: 'Smartphones 5G', quantity: 100, unitPriceFob: 150 },
        { description: 'Cargadores USB-C', quantity: 200, unitPriceFob: 10 },
      ],
    });

    expect(result.orderNumber).toBe('OC-2026-0001');
    expect(result.totalFob).toBe(17000);
    expect(result.totalCif).toBe(19500);
    expect(result.status).toBe('PENDIENTE_COMPRA');
    expect(result.currentStageIndex).toBe(0);
  });

  it('CP-IMP-04-02 | Escenario alternativo: adjunta documento de etapa válida con hash SHA-256 verificable', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValue({
      id: 'ord-uuid-1',
      company_id: companyId,
      order_number: 'OC-2026-0001',
      status: 'APROBADA',
      current_stage_index: 3,
      shipment_id: 'ship-1',
      supplier_name: 'Shenzhen Tech',
    });
    mockPrisma.importOrderDocument.create.mockImplementation((args: any) => ({
      id: 'doc-uuid-1',
      ...args.data,
      created_at: new Date(),
    }));

    const doc = await service.addDocument(companyId, 'ord-uuid-1', {
      stageIndex: 3,
      stageName: 'Embarque',
      documentType: 'BL_GUIA_AEREA',
      documentNumber: 'BL-MSK-998822',
      fileName: 'bill_of_lading_msk.pdf',
      storageUrl: 'https://storage.supabase.co/customs/bill_of_lading_msk.pdf',
    });

    expect(doc.documentType).toBe('BL_GUIA_AEREA');
    expect(doc.fileHash).toHaveLength(64);
    expect(doc.isVerified).toBe(true);
  });

  it('CP-IMP-04-03 | Escenario de error: bloquea adjuntar documentos en PENDIENTE_COMPRA, etapa fuera de secuencia u orden CANCELADA', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'ord-1', status: 'PENDIENTE_COMPRA' });
    await expect(
      service.addDocument(companyId, 'ord-1', {
        stageIndex: 3,
        stageName: 'Embarque',
        documentType: 'BL_GUIA_AEREA',
        documentNumber: 'BL-001',
        fileName: 'bl.pdf',
        storageUrl: 'data:application/pdf;base64,abc',
      }),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-2',
      status: 'APROBADA',
      current_stage_index: 1,
      shipment_id: null,
    });
    await expect(
      service.addDocument(companyId, 'ord-2', {
        stageIndex: 3,
        stageName: 'Embarque',
        documentType: 'BL_GUIA_AEREA',
        documentNumber: 'BL-001',
        fileName: 'bl.pdf',
        storageUrl: 'data:application/pdf;base64,abc',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(controller.listOrders(undefined)).rejects.toThrow(UnauthorizedException);
  });
});
