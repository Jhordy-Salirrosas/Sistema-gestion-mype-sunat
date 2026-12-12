import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ImportOrderService } from '../../../src/modules/customs/application/services/importOrderService';

function createPrismaMock() {
  return {
    importOrder: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({
        id: 'o1',
        order_number: 'OC-2026-0001',
        supplier_name: 'Acme',
        supplier_country: 'CN',
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        total_fob: 1000,
        status: 'PENDIENTE_COMPRA',
        items: [],
        stages: [],
        documents: [],
      }),
      update: jest.fn().mockResolvedValue({
        id: 'o1',
        order_number: 'OC-2026-0001',
        supplier_name: 'Acme',
        supplier_country: 'CN',
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        total_fob: 1000,
        status: 'EN_TRANSITO',
        items: [],
        stages: [],
        documents: [],
      }),
    },
    importOrderDocument: {
      create: jest.fn().mockResolvedValue({
        id: 'doc1',
        order_id: 'o1',
        stage_index: 1,
        stage_name: 'Aprobación / OC',
        document_type: 'ORDEN_COMPRA',
        document_number: 'OC-1',
        file_name: 'oc.pdf',
        storage_url: 'https://cdn/oc.pdf',
        file_hash: 'h1',
        file_size_bytes: 100,
        mime_type: 'application/pdf',
        is_mandatory: true,
        is_verified: true,
        uploaded_by: 'User',
        created_at: new Date(),
      }),
    },
    importOrderStageHistory: {
      create: jest.fn().mockResolvedValue({ id: 'sh1' }),
    },
    customsShipment: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'sh1', shipment_number: 'EXP-2026-0001' }),
    },
    customsDocument: {
      create: jest.fn().mockResolvedValue({ id: 'cd1' }),
    },
    customsEvent: {
      create: jest.fn().mockResolvedValue({ id: 'ce1' }),
    },
    importQuotation: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    foreignSupplier: {
      findFirst: jest.fn().mockResolvedValue(null),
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
  };
}

describe('ImportOrderService (ramas completas)', () => {
  it('lista órdenes con filtros y maneja getOrderById en todos sus estados', async () => {
    const prisma = createPrismaMock();
    prisma.importOrder.findMany.mockResolvedValueOnce([
      {
        id: 'o1',
        order_number: 'OC-1',
        supplier_name: 'Acme',
        supplier_country: 'CN',
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        total_fob: 100,
        status: 'EN_TRANSITO',
        items: [{ id: 'i1', product_code: 'P1', description: 'D1', hs_code: '8471', quantity: 1, unit_price_fob: 100, total_fob: 100, unit_code: 'NIU' }],
        stages: [{ id: 's1', stage_index: 0, stage_name: 'Solicitud', status: 'COMPLETADO', transition_date: new Date(), user_name: 'U', evidence_notes: 'N', document_url: null }],
        documents: [{ id: 'd1', order_id: 'o1', stage_index: 0, stage_name: 'Solicitud', document_type: 'SOL', document_number: '1', file_name: 'f.pdf', storage_url: 'u', file_hash: 'h', file_size_bytes: 10, mime_type: 'pdf', is_mandatory: true, is_verified: true, uploaded_by: 'U', created_at: new Date() }],
      },
    ]);
    const svc = new ImportOrderService(prisma as never);

    const listRes = await svc.listOrders('c1', { status: 'EN_TRANSITO', search: 'OC' });
    expect(listRes.total).toBe(1);
    await svc.listOrders('c1');

    prisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await expect(svc.getOrderById('c1', 'missing')).rejects.toThrow(NotFoundException);

    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'PENDIENTE_COMPRA' });
    await expect(svc.getOrderById('c1', 'o1')).rejects.toThrow(BadRequestException);

    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CANCELADA' });
    await expect(svc.getOrderById('c1', 'o1')).rejects.toThrow(BadRequestException);

    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CONFIRMADA', total_fob: 100 });
    const ok = await svc.getOrderById('c1', 'o1');
    expect(ok.id).toBe('o1');
  });

  it('valida reglas de createOrder (duplicado, PE, maestros, coherencia puerto/transporte, cotización y documentos)', async () => {
    const prisma = createPrismaMock();
    const svc = new ImportOrderService(prisma as never);

    const baseDto = {
      supplierName: 'Shenzhen Co',
      supplierCountry: 'CN',
      items: [{ description: 'Item', quantity: 2, unitPriceFob: 50 }],
    };

    // Duplicado
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'dup' });
    await expect(svc.createOrder('c1', { ...baseDto, orderNumber: 'OC-1' } as never)).rejects.toThrow(ConflictException);

    // País PE
    await expect(svc.createOrder('c1', { ...baseDto, supplierCountry: 'PE' } as never)).rejects.toThrow(BadRequestException);

    // Incoterm inactivo
    prisma.incoterm.count.mockResolvedValueOnce(1);
    prisma.incoterm.findUnique.mockResolvedValueOnce({ code: 'FOB', is_active: false });
    await expect(svc.createOrder('c1', baseDto as never)).rejects.toThrow(BadRequestException);

    // Moneda inactiva
    prisma.currency.count.mockResolvedValueOnce(1);
    prisma.currency.findUnique.mockResolvedValueOnce(null);
    await expect(svc.createOrder('c1', baseDto as never)).rejects.toThrow(BadRequestException);

    // Puerto inactivo
    prisma.port.count.mockResolvedValueOnce(1);
    prisma.port.findFirst.mockResolvedValueOnce(null);
    await expect(svc.createOrder('c1', { ...baseDto, portOfOrigin: 'CNSHA' } as never)).rejects.toThrow(BadRequestException);

    // Puertos iguales
    await expect(svc.createOrder('c1', { ...baseDto, portOfOrigin: 'CALLAO', portOfDestination: 'CALLAO' } as never)).rejects.toThrow(BadRequestException);

    // Incoherencia aéreo con puerto marítimo
    await expect(svc.createOrder('c1', { ...baseDto, transportMode: 'AEREO', portOfDestination: 'CALLAO' } as never)).rejects.toThrow(BadRequestException);

    // Incoherencia marítimo con aeropuerto
    await expect(svc.createOrder('c1', { ...baseDto, transportMode: 'MARITIMO', portOfDestination: 'AEROPUERTO JORGE CHAVEZ' } as never)).rejects.toThrow(BadRequestException);

    // Cotización no encontrada / no adjudicada / ya tiene pedido / ítems no coinciden
    prisma.importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(svc.createOrder('c1', { ...baseDto, quotationId: 'q1' } as never)).rejects.toThrow(NotFoundException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'BORRADOR' });
    await expect(svc.createOrder('c1', { ...baseDto, quotationId: 'q1' } as never)).rejects.toThrow(BadRequestException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({ id: 'q1', status: 'ADJUDICADA', order: { order_number: 'OC-9' } });
    await expect(svc.createOrder('c1', { ...baseDto, quotationId: 'q1' } as never)).rejects.toThrow(ConflictException);

    prisma.importQuotation.findFirst.mockResolvedValueOnce({
      id: 'q1',
      status: 'ADJUDICADA',
      awarded_proforma_id: 'pf1',
      proformas: [{ id: 'pf1', status: 'GANADORA', items: [{ quantity: 1, unit_price: 10 }, { quantity: 1, unit_price: 20 }] }],
    });
    await expect(svc.createOrder('c1', { ...baseDto, quotationId: 'q1' } as never)).rejects.toThrow(BadRequestException);

    // Creación exitosa con cotización ganadora y documento de proforma
    prisma.importQuotation.findFirst.mockResolvedValueOnce({
      id: 'q1',
      status: 'ADJUDICADA',
      awarded_proforma_id: 'pf1',
      proformas: [
        {
          id: 'pf1',
          status: 'GANADORA',
          proforma_number: 'PF-1',
          document_name: 'pf.pdf',
          supplier_id: 'fs1',
          items: [{ sku: 'SKU1', description: 'Prod', hs_code: '8471.30', quantity: 2, unit_price: 50 }],
        },
      ],
    });
    prisma.foreignSupplier.findFirst.mockResolvedValueOnce({ id: 'fs1' });
    await svc.createOrder('c1', {
      ...baseDto,
      quotationId: 'q1',
      documentUrl: '/customs/quotations/q1/proformas/pf1/document',
      expectedArrivalDate: '2026-12-20',
    } as never);

    // Creación sin cotización pero con documentUrl externo
    await svc.createOrder('c1', {
      ...baseDto,
      documentUrl: 'https://cdn.example/pf.pdf',
      portOfDestination: 'CALLAO',
    } as never);
  });

  it('cubre addDocument, listDocuments, getChecklist, advanceStage y generateShipment', async () => {
    const prisma = createPrismaMock();
    const svc = new ImportOrderService(prisma as never);

    // addDocument validaciones de orden y etapa
    prisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await expect(svc.addDocument('c1', 'o1', {} as never)).rejects.toThrow(NotFoundException);

    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'PENDIENTE_COMPRA' });
    await expect(svc.addDocument('c1', 'o1', {} as never)).rejects.toThrow(BadRequestException);

    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CANCELADA' });
    await expect(svc.addDocument('c1', 'o1', {} as never)).rejects.toThrow(BadRequestException);

    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CONFIRMADA', current_stage_index: 0 });
    await expect(svc.addDocument('c1', 'o1', { stageIndex: 99 } as never)).rejects.toThrow(BadRequestException);

    // Sin shipment_id y stageIndex > 2
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CONFIRMADA', current_stage_index: 1, shipment_id: null });
    await expect(svc.addDocument('c1', 'o1', { stageIndex: 3 } as never)).rejects.toThrow(BadRequestException);

    // Con shipment_id, sin DAM y stageIndex >= 7
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'EN_TRANSITO', current_stage_index: 6, shipment_id: 'sh1', declarations: [] });
    await expect(svc.addDocument('c1', 'o1', { stageIndex: 7 } as never)).rejects.toThrow(BadRequestException);

    // Validación secuencial normal
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CONFIRMADA', current_stage_index: 0, shipment_id: null });
    await expect(svc.addDocument('c1', 'o1', { stageIndex: 2 } as never)).rejects.toThrow(BadRequestException);

    // Tipo de documento no permitido en etapa
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CONFIRMADA', current_stage_index: 0, shipment_id: null });
    await expect(svc.addDocument('c1', 'o1', { stageIndex: 1, documentType: 'INVALIDO' } as never)).rejects.toThrow(BadRequestException);

    // addDocument exitoso con shipment_id (replica en customsDocument y customsEvent)
    prisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'o1',
      status: 'EN_DESPACHO',
      current_stage_index: 7,
      shipment_id: 'sh1',
      supplier_name: 'Acme',
      declarations: [{ id: 'd1' }],
    });
    await svc.addDocument('c1', 'o1', {
      stageIndex: 1,
      documentType: 'ORDEN_COMPRA',
      documentNumber: 'OC-1',
      fileName: 'oc.pdf',
      storageUrl: 'https://cdn/oc.pdf',
    } as never);
    expect(prisma.customsDocument.create).toHaveBeenCalled();

    // listDocuments y getChecklist
    prisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await expect(svc.listDocuments('c1', 'o1')).rejects.toThrow(NotFoundException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'PENDIENTE_COMPRA', documents: [] });
    await expect(svc.listDocuments('c1', 'o1')).rejects.toThrow(BadRequestException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CANCELADA', documents: [] });
    await expect(svc.listDocuments('c1', 'o1')).rejects.toThrow(BadRequestException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'o1',
      status: 'CONFIRMADA',
      documents: [{ id: 'd1', order_id: 'o1', stage_index: 1, stage_name: 'Aprobación / OC', document_type: 'ORDEN_COMPRA', document_number: '1', file_name: 'f.pdf', storage_url: 'u', file_hash: 'h', file_size_bytes: 1, mime_type: 'pdf', is_mandatory: true, is_verified: true, uploaded_by: 'U', created_at: new Date() }],
    });
    expect(await svc.listDocuments('c1', 'o1')).toHaveLength(1);

    prisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await expect(svc.getChecklist('c1', 'o1')).rejects.toThrow(NotFoundException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'PENDIENTE_COMPRA', documents: [] });
    await expect(svc.getChecklist('c1', 'o1')).rejects.toThrow(BadRequestException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CANCELADA', documents: [] });
    await expect(svc.getChecklist('c1', 'o1')).rejects.toThrow(BadRequestException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CONFIRMADA', current_stage_index: 1, documents: [{ id: 'd1', stage_index: 1 }] });
    expect((await svc.getChecklist('c1', 'o1')).length).toBeGreaterThan(0);

    // advanceStage errores y transiciones
    prisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await expect(svc.advanceStage('c1', 'o1', { nextStageIndex: 1 } as never)).rejects.toThrow(NotFoundException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'PENDIENTE_COMPRA' });
    await expect(svc.advanceStage('c1', 'o1', { nextStageIndex: 1 } as never)).rejects.toThrow(BadRequestException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CANCELADA' });
    await expect(svc.advanceStage('c1', 'o1', { nextStageIndex: 1 } as never)).rejects.toThrow(BadRequestException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CONFIRMADA' });
    await expect(svc.advanceStage('c1', 'o1', { nextStageIndex: 99 } as never)).rejects.toThrow(BadRequestException);

    for (const idx of [3, 5, 7, 10, 12, 13]) {
      prisma.importOrder.findFirst.mockResolvedValueOnce({
        id: 'o1',
        order_number: 'OC-1',
        status: 'CONFIRMADA',
        current_stage_index: 2,
        current_stage: 'Proforma',
        shipment_id: idx === 3 ? null : 'sh1',
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
      });
      await svc.advanceStage('c1', 'o1', {
        nextStageIndex: idx,
        documentUrl: idx === 3 ? 'https://cdn/bl.pdf' : undefined,
      } as never);
    }

    // generateShipment errores, existente y creación nueva
    prisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await expect(svc.generateShipment('c1', 'o1')).rejects.toThrow(NotFoundException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'PENDIENTE_COMPRA' });
    await expect(svc.generateShipment('c1', 'o1')).rejects.toThrow(BadRequestException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CANCELADA' });
    await expect(svc.generateShipment('c1', 'o1')).rejects.toThrow(BadRequestException);
    prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', status: 'CONFIRMADA', shipment_id: 'sh1', shipment: { id: 'sh1' } });
    await expect(svc.generateShipment('c1', 'o1')).resolves.toEqual({ id: 'sh1' });
    prisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'o1',
      order_number: 'OC-1',
      status: 'CONFIRMADA',
      current_stage_index: 2,
      incoterm: 'FOB',
      currency_code: 'USD',
      transport_mode: 'MARITIMO',
    });
    await svc.generateShipment('c1', 'o1', { etdDate: '2026-10-01', etaDate: '2026-10-20' });
  });
});
