import { BadRequestException, ConflictException } from '@nestjs/common';
import { ImportOrderService } from '../../../src/modules/customs/application/services/importOrderService';

describe('ImportOrderService (Fase 3 - Órdenes de Importación, Documentos y Flujo Aduanero)', () => {
  let service: ImportOrderService;
  let mockPrisma: any;

  const companyId = 'company-test-100';

  beforeEach(() => {
    mockPrisma = {
      importOrder: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
      importOrderStageHistory: {
        create: jest.fn(),
      },
      importOrderDocument: {
        create: jest.fn(),
        findMany: jest.fn(),
      },
      customsShipment: {
        create: jest.fn(),
        count: jest.fn(),
      },
      customsDocument: {
        create: jest.fn(),
      },
      customsEvent: {
        create: jest.fn(),
      },
    };

    service = new ImportOrderService(mockPrisma);
  });

  it('debe crear una orden de importación calculando valor FOB, CIF estimado y etapas iniciales', async () => {
    mockPrisma.importOrder.count.mockResolvedValue(0);
    mockPrisma.importOrder.findFirst.mockResolvedValue(null);

    mockPrisma.importOrder.create.mockImplementation((args: any) => ({
      id: 'ord-uuid-1',
      ...args.data,
      total_fob: args.data.total_fob,
      estimated_freight: args.data.estimated_freight,
      estimated_insurance: args.data.estimated_insurance,
      total_cif: args.data.total_cif,
      items: args.data.items.create.map((it: any, idx: number) => ({ id: `item-${idx}`, ...it })),
      stages: args.data.stages.create.map((st: any, idx: number) => ({ id: `stage-${idx}`, ...st })),
      documents: [],
    }));

    const result = await service.createOrder(companyId, {
      supplierName: 'Shenzhen Tech Electronics Co.',
      supplierCountry: 'CN',
      incoterm: 'FOB',
      currencyCode: 'USD',
      estimatedFreight: 2000.0,
      estimatedInsurance: 500.0,
      items: [
        { description: 'Smartphones Android 5G', quantity: 100, unitPriceFob: 150.0 }, // 15000 FOB
        { description: 'Cargadores USB-C 65W', quantity: 200, unitPriceFob: 10.0 },    // 2000 FOB
      ],
    });

    expect(result.orderNumber).toBe('OC-2026-0001');
    expect(result.totalFob).toBe(17000.0);
    expect(result.estimatedFreight).toBe(2000.0);
    expect(result.estimatedInsurance).toBe(500.0);
    expect(result.totalCif).toBe(19500.0);
    expect(result.status).toBe('PENDIENTE_COMPRA');
    expect(result.currentStage).toBe('Solicitud');
    expect(result.currentStageIndex).toBe(0);
    expect(result.stages.length).toBe(1); // Solicitud -> enviada a Compras
  });

  it('debe rechazar la creación si el número de orden ya existe', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValue({ id: 'existing-ord', order_number: 'OC-2026-0089' });

    await expect(
      service.createOrder(companyId, {
        orderNumber: 'OC-2026-0089',
        supplierName: 'Shenzhen Tech',
        items: [{ description: 'Test', quantity: 10, unitPriceFob: 5 }],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('vincula quotationId aceptada en Apartado 1, hereda documento proforma y bloquea duplicados', async () => {
    mockPrisma.importOrder.count.mockResolvedValue(1);
    mockPrisma.importOrder.findFirst.mockResolvedValue(null);
    mockPrisma.importQuotation = {
      findFirst: jest.fn().mockResolvedValue({
        id: 'q-win-1',
        status: 'ADJUDICADA',
        awarded_proforma_id: 'p-win-1',
        order: null,
        proformas: [
          {
            id: 'p-win-1',
            status: 'GANADORA',
            supplier_id: 'sup-1',
            proforma_number: 'PI-001',
            document_name: 'pi-silicon.pdf',
            document_mime_type: 'application/pdf',
            document_size_bytes: 2048,
            items: [
              {
                sku: 'PIN-ANY-01',
                description: 'Pintura',
                quantity: 100,
                unit_price: 3.56,
                unit_code: 'GLI',
                hs_code: '3208100000',
              },
            ],
          },
        ],
      }),
    };
    mockPrisma.importOrder.create.mockImplementation((args: any) => ({
      id: 'ord-from-quote',
      ...args.data,
      items: [],
      stages: [],
      documents: [],
    }));

    // Si intenta agregar una fila extra respecto a la oferta aceptada, debe rechazar
    await expect(
      service.createOrder(companyId, {
        quotationId: 'q-win-1',
        supplierName: 'Silicon Valley Components',
        proformaNumber: 'PI-001',
        items: [
          { productCode: 'PIN-ANY-01', description: 'Pintura', quantity: 100, unitPriceFob: 3.56 },
          { productCode: 'OTRO-01', description: 'Extra no cotizado', quantity: 5, unitPriceFob: 10 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    const res = await service.createOrder(companyId, {
      quotationId: 'q-win-1',
      supplierName: 'Silicon Valley Components',
      proformaNumber: 'PI-001',
      // Aunque el cliente intentara variar cantidad/precio, el backend preserva los de la oferta ganadora
      items: [{ productCode: 'PIN-ANY-01', description: 'Pintura', quantity: 1, unitPriceFob: 0.01 }],
    });

    expect(res.quotationId).toBe('q-win-1');
    expect(res.totalFob).toBe(356);
    expect(mockPrisma.importOrderDocument.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          document_type: 'PROFORMA',
          file_name: 'pi-silicon.pdf',
          storage_url: '/customs/quotations/q-win-1/proformas/p-win-1/document',
        }),
      }),
    );

    mockPrisma.importQuotation.findFirst.mockResolvedValue({
      id: 'q-win-1',
      status: 'ADJUDICADA',
      order: { id: 'ord-from-quote', order_number: 'OC-2026-0002' },
    });
    await expect(
      service.createOrder(companyId, {
        quotationId: 'q-win-1',
        supplierName: 'Silicon Valley Components',
        items: [{ description: 'Pintura', quantity: 100, unitPriceFob: 3.56 }],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('debe registrar un documento de checklist con hash SHA-256 para una orden', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValue({
      id: 'ord-uuid-1',
      company_id: companyId,
      order_number: 'OC-2026-0001',
      supplier_name: 'Shenzhen Tech',
    });

    mockPrisma.importOrderDocument.create.mockImplementation((args: any) => ({
      id: 'doc-uuid-1',
      ...args.data,
      created_at: new Date(),
    }));

    const result = await service.addDocument(companyId, 'ord-uuid-1', {
      stageIndex: 3,
      stageName: 'Embarque',
      documentType: 'BL_GUIA_AEREA',
      documentNumber: 'BL-MSK-998822',
      fileName: 'bill_of_lading_msk.pdf',
      storageUrl: 'https://storage.supabase.co/customs/bill_of_lading_msk.pdf',
    });

    expect(result.id).toBe('doc-uuid-1');
    expect(result.documentType).toBe('BL_GUIA_AEREA');
    expect(result.fileHash).toBeDefined();
    expect(result.fileHash?.length).toBe(64); // SHA-256 64 hex chars
    expect(result.isVerified).toBe(true);
  });

  it('debe generar el checklist de 14 etapas indicando documentos adjuntos y pendientes', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValue({
      id: 'ord-uuid-1',
      company_id: companyId,
      current_stage_index: 3,
      documents: [
        {
          id: 'doc-1',
          stage_index: 1,
          document_type: 'ORDEN_COMPRA',
          document_number: 'OC-2026-0001',
          file_name: 'oc_signed.pdf',
          storage_url: 'https://...',
          file_hash: 'hash123',
          is_verified: true,
          created_at: new Date(),
        },
      ],
    });

    const checklist = await service.getChecklist(companyId, 'ord-uuid-1');

    expect(checklist.length).toBe(14);
    expect(checklist[1].isCompleted).toBe(true);
    expect(checklist[1].mandatoryDocType).toBe('ORDEN_COMPRA');
    expect(checklist[3].isCurrent).toBe(true);
    expect(checklist[3].isCompleted).toBe(false);
  });

  it('debe avanzar la orden de etapa, vincular expediente aduanero y registrar el historial auditable', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValue({
      id: 'ord-uuid-1',
      company_id: companyId,
      order_number: 'OC-2026-0001',
      supplier_name: 'Shenzhen Tech',
      current_stage_index: 1,
      current_stage: 'Aprobación / OC',
      status: 'APROBADA',
      shipment_id: null,
      documents: [],
    });

    mockPrisma.customsShipment.count.mockResolvedValue(0);
    mockPrisma.customsShipment.create.mockResolvedValue({
      id: 'shipment-uuid-99',
      shipment_number: 'EXP-2026-0001',
    });

    mockPrisma.importOrder.update.mockImplementation((args: any) => ({
      id: 'ord-uuid-1',
      order_number: 'OC-2026-0001',
      supplier_name: 'Shenzhen Tech',
      current_stage_index: args.data.current_stage_index,
      current_stage: args.data.current_stage,
      status: args.data.status,
      shipment_id: args.data.shipment_id,
      items: [],
      stages: [
        { stage_index: 3, stage_name: 'Embarque', status: 'COMPLETADO', user_name: 'carlos.ahumada' },
      ],
      documents: [],
    }));

    const result = await service.advanceStage(companyId, 'ord-uuid-1', {
      nextStageIndex: 3, // Embarque
      stageName: 'Embarque',
      userName: 'carlos.ahumada',
      evidenceNotes: 'Bill of Lading emitido por naviera.',
      documentUrl: 'https://storage/bl.pdf',
      documentType: 'BL_GUIA_AEREA',
      documentNumber: 'BL-9921',
      fileName: 'bl.pdf',
    });

    expect(mockPrisma.importOrderStageHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        order_id: 'ord-uuid-1',
        stage_index: 3,
        stage_name: 'Embarque',
        user_name: 'carlos.ahumada',
      }),
    });

    expect(result.currentStage).toBe('Embarque');
    expect(result.status).toBe('EN_TRANSITO');
    expect(mockPrisma.customsShipment.create).toHaveBeenCalled();
  });

  it('debe rechazar etapas con índice inválido fuera del rango 0..13', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValue({ id: 'ord-1' });

    await expect(
      service.advanceStage(companyId, 'ord-1', {
        nextStageIndex: 99,
        stageName: 'Inexistente',
        userName: 'operador',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('debe listar órdenes con filtros opcionales de status y búsqueda', async () => {
    mockPrisma.importOrder.findMany.mockResolvedValue([
      {
        id: 'ord-1',
        order_number: 'OC-2026-0001',
        supplier_name: 'Tech Co',
        items: [],
        stages: [],
        documents: [],
      },
    ]);

    const res = await service.listOrders(companyId, { status: 'APROBADA', search: 'Tech' });
    expect(res.total).toBe(1);
    expect(res.items[0].orderNumber).toBe('OC-2026-0001');
  });

  it('debe obtener orden por ID o lanzar NotFoundException si no existe', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await expect(service.getOrderById(companyId, 'non-existent')).rejects.toThrow();

    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-1',
      order_number: 'OC-2026-0001',
      supplier_name: 'Tech Co',
      items: [],
      stages: [],
      documents: [],
    });
    const ord = await service.getOrderById(companyId, 'ord-1');
    expect(ord.orderNumber).toBe('OC-2026-0001');
  });

  it('debe generar expediente aduanero si la orden no tiene uno vinculado', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-1',
      order_number: 'OC-2026-0001',
      shipment_id: 'ship-existing',
      shipment: { id: 'ship-existing' },
    });
    const existing = await service.generateShipment(companyId, 'ord-1');
    expect(existing.id).toBe('ship-existing');

    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-2',
      order_number: 'OC-2026-0002',
      shipment_id: null,
      current_stage_index: 3,
      incoterm: 'FOB',
      currency_code: 'USD',
      transport_mode: 'MARITIMO',
      supplier_country: 'CN',
    });
    mockPrisma.customsShipment.count.mockResolvedValue(5);
    mockPrisma.customsShipment.create.mockResolvedValue({ id: 'ship-new' });

    const created = await service.generateShipment(companyId, 'ord-2', {
      customsBrokerId: 'broker-1',
      originCountryCode: 'CN',
    });
    expect(created.id).toBe('ship-new');
    expect(mockPrisma.importOrder.update).toHaveBeenCalledWith({
      where: { id: 'ord-2' },
      data: { shipment_id: 'ship-new' },
    });
  });

  it('debe listar documentos de una orden o arrojar error si la orden no existe', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await expect(service.listDocuments(companyId, 'ord-none')).rejects.toThrow();

    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-1',
      documents: [
        {
          id: 'doc-1',
          order_id: 'ord-1',
          stage_index: 1,
          stage_name: 'Aprobación',
          document_type: 'FACTURA_COMERCIAL',
          document_number: 'INV-123',
          file_name: 'inv.pdf',
          storage_url: 'https://url',
          is_mandatory: true,
          is_verified: true,
          created_at: new Date(),
        },
      ],
    });

    const docs = await service.listDocuments(companyId, 'ord-1');
    expect(docs.length).toBe(1);
    expect(docs[0].documentType).toBe('FACTURA_COMERCIAL');
  });

  it('debe rechazar país PE, puertos idénticos o incoherencia entre transporte y puerto', async () => {
    await expect(
      service.createOrder(companyId, {
        supplierName: 'Proveedor Nacional Test',
        supplierCountry: 'PE',
        transportMode: 'MARITIMO',
        portOfOrigin: 'SHANGHAI',
        portOfDestination: 'CALLAO',
        items: [{ description: 'Insumo', quantity: 10, unitPriceFob: 5 }],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.createOrder(companyId, {
        supplierName: 'Shenzhen Co.',
        supplierCountry: 'CN',
        transportMode: 'MARITIMO',
        portOfOrigin: 'CALLAO',
        portOfDestination: 'CALLAO',
        items: [{ description: 'Insumo', quantity: 10, unitPriceFob: 5 }],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.createOrder(companyId, {
        supplierName: 'Silicon Valley Co.',
        supplierCountry: 'US',
        transportMode: 'AEREO',
        portOfOrigin: 'PUERTO DE LOS ANGELES',
        portOfDestination: 'PUERTO DEL CALLAO (MARÍTIMO)',
        items: [{ description: 'Insumo', quantity: 10, unitPriceFob: 5 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('bloquea avanzar etapas y generar expediente mientras el pedido siga en PENDIENTE_COMPRA', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValue({
      id: 'ord-pending-1',
      order_number: 'OC-2026-0099',
      status: 'PENDIENTE_COMPRA',
      current_stage_index: 0,
      documents: [],
    });

    await expect(
      service.advanceStage(companyId, 'ord-pending-1', {
        nextStageIndex: 3,
        stageName: 'Embarque',
        userName: 'operador',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(service.generateShipment(companyId, 'ord-pending-1')).rejects.toThrow(BadRequestException);
  });

  it('valida coherencia etapa-documento y bloquea adjuntar documentos en PENDIENTE_COMPRA', async () => {
    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-pending-1',
      status: 'PENDIENTE_COMPRA',
    });

    await expect(
      service.addDocument(companyId, 'ord-pending-1', {
        stageIndex: 3,
        stageName: 'Embarque',
        documentType: 'BL_GUIA_AEREA',
        documentNumber: 'BL-001',
        fileName: 'bl.pdf',
        storageUrl: 'data:application/pdf;base64,abc',
      }),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-approved-1',
      status: 'APROBADA',
      supplier_name: 'Shenzhen Co.',
    });

    await expect(
      service.addDocument(companyId, 'ord-approved-1', {
        stageIndex: 4,
        stageName: 'Tránsito',
        documentType: 'DAM_DUA',
        documentNumber: 'DAM-001',
        fileName: 'dam.pdf',
        storageUrl: 'data:application/pdf;base64,abc',
      }),
    ).rejects.toThrow(BadRequestException);

    // Bloqueo secuencial: orden en etapa 1 sin expediente no puede subir documentos de etapa 3+
    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-seq-1',
      status: 'APROBADA',
      current_stage: 'Aprobación / OC',
      current_stage_index: 1,
      shipment_id: null,
      supplier_name: 'Shenzhen Co.',
    });

    await expect(
      service.addDocument(companyId, 'ord-seq-1', {
        stageIndex: 3,
        stageName: 'Embarque',
        documentType: 'BL_GUIA_AEREA',
        documentNumber: 'BL-001',
        fileName: 'bl.pdf',
        storageUrl: 'data:application/pdf;base64,abc',
      }),
    ).rejects.toThrow(BadRequestException);

    // Orden con shipment pero sin DAM no puede subir etapa 7+
    mockPrisma.importOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-seq-2',
      status: 'APROBADA',
      current_stage: 'Arribo',
      current_stage_index: 5,
      shipment_id: 'ship-1',
      declarations: [],
      supplier_name: 'Shenzhen Co.',
    });
    await expect(
      service.addDocument(companyId, 'ord-seq-2', {
        stageIndex: 7,
        stageName: 'DAM',
        documentType: 'DAM_DUA',
        documentNumber: '118-2026-10-0001',
        fileName: 'dam.pdf',
        storageUrl: 'data:application/pdf;base64,abc',
      }),
    ).rejects.toThrow(BadRequestException);

    // Orden CANCELADA bloquea consulta, documento y expediente
    mockPrisma.importOrder.findFirst.mockResolvedValue({ id: 'ord-canc', status: 'CANCELADA', items: [], stages: [], documents: [] });
    await expect(service.getOrderById(companyId, 'ord-canc')).rejects.toThrow(BadRequestException);
    await expect(service.generateShipment(companyId, 'ord-canc')).rejects.toThrow(BadRequestException);
    await expect(
      service.addDocument(companyId, 'ord-canc', {
        stageIndex: 1,
        stageName: 'Aprobación',
        documentType: 'ORDEN_COMPRA',
        documentNumber: 'OC-1',
        fileName: 'oc.pdf',
        storageUrl: 'data:application/pdf;base64,abc',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('valida cotización adjudicada, catálogos activos y proforma al crear orden desde cotización', async () => {
    (mockPrisma as any).incoterm = { count: jest.fn().mockResolvedValue(1), findUnique: jest.fn().mockResolvedValue({ code: 'FOB', is_active: true }) };
    (mockPrisma as any).currency = { count: jest.fn().mockResolvedValue(1), findUnique: jest.fn().mockResolvedValue({ code: 'USD', is_active: true }) };
    (mockPrisma as any).port = { count: jest.fn().mockResolvedValue(1), findFirst: jest.fn().mockResolvedValue({ code: 'CALLAO', status: 'ACTIVE' }) };
    (mockPrisma as any).foreignSupplier = { findFirst: jest.fn().mockResolvedValue({ id: 'fs-1' }) };
    (mockPrisma as any).importQuotation = { findFirst: jest.fn() };

    const baseDto: any = {
      quotationId: 'q-1',
      supplierId: 'fs-1',
      supplierName: 'Shenzhen Tech',
      supplierCountry: 'CN',
      transportMode: 'MARITIMO',
      portOfOrigin: 'SHANGHAI',
      portOfDestination: 'CALLAO',
      documentUrl: '/customs/quotations/q-1/proformas/p-1/document',
      items: [{ description: 'Micro', quantity: 10, unitPriceFob: 5, hsCode: '8542.31.00.00' }],
    };

    (mockPrisma as any).importQuotation.findFirst.mockResolvedValueOnce(null);
    await expect(service.createOrder(companyId, baseDto)).rejects.toThrow(/no encontrada/i);

    (mockPrisma as any).importQuotation.findFirst.mockResolvedValueOnce({ id: 'q-1', status: 'BORRADOR', proformas: [] });
    await expect(service.createOrder(companyId, baseDto)).rejects.toThrow(/aceptada/i);

    (mockPrisma as any).importQuotation.findFirst.mockResolvedValueOnce({ id: 'q-1', status: 'ADJUDICADA', order: { order_number: 'OC-1' }, proformas: [] });
    await expect(service.createOrder(companyId, baseDto)).rejects.toThrow(/ya tiene un pedido/i);

    (mockPrisma as any).importQuotation.findFirst.mockResolvedValueOnce({
      id: 'q-1',
      status: 'ADJUDICADA',
      awarded_proforma_id: 'p-1',
      proformas: [{ id: 'p-1', status: 'GANADORA', items: [{ description: 'A', quantity: 1, unit_price: 2 }, { description: 'B', quantity: 1, unit_price: 2 }] }],
    });
    await expect(service.createOrder(companyId, baseDto)).rejects.toThrow(/coincidir exactamente/i);

    // Éxito desde cotización adjudicada con proforma ganadora y documento adjunto
    (mockPrisma as any).importQuotation.findFirst.mockResolvedValueOnce({
      id: 'q-1',
      status: 'ADJUDICADA',
      awarded_proforma_id: 'p-1',
      proformas: [
        {
          id: 'p-1',
          status: 'GANADORA',
          proforma_number: 'PI-99',
          document_name: 'pi.pdf',
          document_mime_type: 'application/pdf',
          document_size_bytes: 1024,
          items: [{ sku: 'MIC-1', description: 'Micro', hs_code: '8542.31.00.00', quantity: 10, unit_price: 5, unit_code: 'NIU' }],
        },
      ],
    });
    mockPrisma.importOrder.findFirst.mockResolvedValue(null);
    mockPrisma.importOrder.count.mockResolvedValue(0);
    mockPrisma.importOrder.create.mockResolvedValue({ id: 'ord-q', order_number: 'OC-2026-0001', items: [], stages: [], documents: [] });

    const created = await service.createOrder(companyId, baseDto);
    expect(created.orderNumber).toBe('OC-2026-0001');
    expect(mockPrisma.importOrderDocument.create).toHaveBeenCalled();

    // Incoterm inactivo y puerto marítimo inválido
    (mockPrisma as any).incoterm.findUnique.mockResolvedValueOnce({ code: 'ZZZ', is_active: false });
    await expect(service.createOrder(companyId, { ...baseDto, quotationId: undefined, incoterm: 'ZZZ' })).rejects.toThrow(/Incoterm/i);

    (mockPrisma as any).currency.findUnique.mockResolvedValueOnce({ code: 'ZZZ', is_active: false });
    await expect(service.createOrder(companyId, { ...baseDto, quotationId: undefined, currencyCode: 'ZZZ' })).rejects.toThrow(/moneda/i);

    (mockPrisma as any).port.findFirst.mockResolvedValueOnce(null);
    await expect(service.createOrder(companyId, { ...baseDto, quotationId: undefined })).rejects.toThrow(/puerto de origen/i);

    await expect(
      service.createOrder(companyId, {
        ...baseDto,
        quotationId: undefined,
        transportMode: 'MARITIMO',
        portOfOrigin: 'AEROPUERTO JORGE CHAVEZ',
      }),
    ).rejects.toThrow(/Incoherencia logística/i);
  });
});
