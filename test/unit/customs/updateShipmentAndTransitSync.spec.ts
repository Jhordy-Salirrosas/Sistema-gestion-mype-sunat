import { BadRequestException } from '@nestjs/common';
import { AddShipmentEventUseCase } from '../../../src/modules/customs/application/use-cases/addShipmentEventUseCase';
import { AddShipmentDocumentUseCase } from '../../../src/modules/customs/application/use-cases/addShipmentDocumentUseCase';
import { UpdateShipmentUseCase } from '../../../src/modules/customs/application/use-cases/updateShipmentUseCase';
import { RegisterDuaWizardUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaWizardUseCase';
import { CustomsPrismaMapper } from '../../../src/modules/customs/infrastructure/persistence/customsPrismaMapper';
import { CustomsDeclarationEntity } from '../../../src/modules/customs/domain/entities/customsDeclarationEntity';
import { ShipmentStatus } from '../../../src/modules/customs/domain/enums/shipmentStatus.enum';
import { type ICustomsShipmentRepositoryPort } from '../../../src/modules/customs/domain/ports/customsShipmentRepositoryPort';
import { PrismaCustomsShipmentRepository } from '../../../src/modules/customs/infrastructure/persistence/prismaCustomsShipmentRepository';

describe('Customs Transit & Arrival Section 3 Sync', () => {
  const companyId = 'comp-1';

  const makeRepoMock = (status: ShipmentStatus = ShipmentStatus.EN_TRANSITO): jest.Mocked<ICustomsShipmentRepositoryPort> => ({
    createShipment: jest.fn(),
    updateShipmentStatus: jest.fn().mockResolvedValue({}),
    findShipmentById: jest.fn().mockResolvedValue({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status,
      etd_date: new Date('2026-12-01'),
      eta_date: new Date('2026-12-20'),
      documents: [{ document_type: 'TRA', document_number: 'COSU6349123450' }],
      events: [],
    }),
    findShipmentByNumber: jest.fn(),
    listShipments: jest.fn(),
    addDocument: jest.fn().mockResolvedValue({ id: 'doc-1' }),
    addEvent: jest.fn().mockResolvedValue({ id: 'evt-1' }),
    getShipmentEvents: jest.fn(),
    getShipmentDocuments: jest.fn(),
    updateShipmentDetails: jest.fn().mockResolvedValue({ id: 'ship-1', transport_doc_number: 'BL-999' }),
    syncLinkedOrderFromShipment: jest.fn().mockResolvedValue(undefined),
  });

  it('transitions EN_TRANSITO -> ARRIBADO on LLEGADA_MEDIO_TRANSPORTE and syncs order stage 5', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    const useCase = new AddShipmentEventUseCase(repo);

    await useCase.execute(
      'ship-1',
      {
        event_type: 'LLEGADA_MEDIO_TRANSPORTE',
        event_timestamp: '2026-12-08T10:00:00Z',
        event_value: 'Arribo de motonave al Muelle Callao',
        reference_code: 'MAN-2026-4581',
        registered_by: 'Operador',
      },
      companyId,
    );

    expect(repo.updateShipmentStatus).toHaveBeenCalledWith('ship-1', companyId, ShipmentStatus.ARRIBADO);
    expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      companyId,
      expect.objectContaining({ stageIndex: 5, stageName: 'Arribo' }),
    );
  });

  it('validates event sequence, no duplicates, manifest format, detail length, and non-future timestamp', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    const useCase = new AddShipmentEventUseCase(repo);

    // Rechaza TERMINO_DESCARGA sin haber arribado
    await expect(
      useCase.execute(
        'ship-1',
        {
          event_type: 'TERMINO_DESCARGA',
          event_timestamp: '2026-12-08T12:00:00Z',
          event_value: 'Descarga completa en terminal',
          reference_code: 'MAN-2026-4581',
          registered_by: 'Op',
        },
        companyId,
      ),
    ).rejects.toThrow(/Primero debes confirmar la Llegada/i);

    // Rechaza manifiesto con espacios ("man   pks ks")
    await expect(
      useCase.execute(
        'ship-1',
        {
          event_type: 'LLEGADA_MEDIO_TRANSPORTE',
          event_timestamp: '2026-12-08T10:00:00Z',
          event_value: 'Nave arribada al terminal sur',
          reference_code: 'man   pks ks',
          registered_by: 'Op',
        },
        companyId,
      ),
    ).rejects.toThrow(/Manifiesto/i);

    // Rechaza detalle demasiado corto ("llegada")
    await expect(
      useCase.execute(
        'ship-1',
        {
          event_type: 'LLEGADA_MEDIO_TRANSPORTE',
          event_timestamp: '2026-12-08T10:00:00Z',
          event_value: 'llegada',
          reference_code: 'MAN-2026-4581',
          registered_by: 'Op',
        },
        companyId,
      ),
    ).rejects.toThrow(/10 y 150 caracteres/i);

    // Rechaza fecha futura
    await expect(
      useCase.execute(
        'ship-1',
        {
          event_type: 'LLEGADA_MEDIO_TRANSPORTE',
          event_timestamp: '2099-01-01T10:00:00Z',
          event_value: 'Arribo de motonave al Callao',
          reference_code: 'MAN-2026-4581',
          registered_by: 'Op',
        },
        companyId,
      ),
    ).rejects.toThrow(/no puede ser futura/i);

    // Rechaza llegada anterior a ETD (2026-12-01)
    await expect(
      useCase.execute(
        'ship-1',
        {
          event_type: 'LLEGADA_MEDIO_TRANSPORTE',
          event_timestamp: '2026-11-25T10:00:00Z',
          event_value: 'Arribo de motonave al Callao',
          reference_code: 'MAN-2026-4581',
          registered_by: 'Op',
        },
        companyId,
      ),
    ).rejects.toThrow(/anterior a la fecha de salida/i);
  });

  it('transitions EN_TRANSITO -> EN_DESPACHO on NUMERACION_DAM and blocks LEVANTE while EN_TRANSITO', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    const useCase = new AddShipmentEventUseCase(repo);

    await expect(
      useCase.execute(
        'ship-1',
        { event_type: 'LEVANTE', event_timestamp: '2026-12-08T10:00:00Z', registered_by: 'Op' },
        companyId,
      ),
    ).rejects.toThrow(BadRequestException);

    await useCase.execute(
      'ship-1',
      { event_type: 'NUMERACION_DAM', event_timestamp: '2026-12-08T10:00:00Z', registered_by: 'Op' },
      companyId,
    );
    expect(repo.updateShipmentStatus).toHaveBeenCalledWith('ship-1', companyId, ShipmentStatus.EN_DESPACHO);
  });

  it('UpdateShipmentUseCase rejects ETA < ETD and saves valid BL + syncs order stage 3', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    const useCase = new UpdateShipmentUseCase(repo);

    await expect(
      useCase.execute(
        'ship-1',
        { etd_date: '2026-12-20', eta_date: '2026-12-10' },
        companyId,
      ),
    ).rejects.toThrow(BadRequestException);

    await useCase.execute(
      'ship-1',
      { bl_number: 'BL-999', issuer_name: 'Maersk', eta_date: '2026-12-25' },
      companyId,
    );

    expect(repo.updateShipmentDetails).toHaveBeenCalledWith(
      'ship-1',
      companyId,
      expect.objectContaining({ blNumber: 'BL-999', issuerName: 'Maersk' }),
    );
    expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      companyId,
      expect.objectContaining({ stageIndex: 3, documentType: 'BL_GUIA_AEREA', documentNumber: 'BL-999' }),
    );
  });

  it('UpdateShipmentUseCase validates B/L format, duplicate B/L, carrier requirement, customs coherence, and ETD/ETA', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    (repo.findShipmentById as jest.Mock).mockResolvedValue({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.EN_TRANSITO,
      transport_mode: 'MARITIMO',
      etd_date: null,
      eta_date: null,
    });
    repo.findDuplicateBlNumber = jest.fn().mockResolvedValue(null);
    const useCase = new UpdateShipmentUseCase(repo);

    // Espacios / texto libre como "awe aqwwa a daw"
    await expect(
      useCase.execute('ship-1', { bl_number: 'awe aqwwa a daw', issuer_name: 'Maersk' }, companyId),
    ).rejects.toThrow(BadRequestException);

    // Naviera obligatoria cuando se registra B/L
    await expect(
      useCase.execute('ship-1', { bl_number: 'COSU6349123450' }, companyId),
    ).rejects.toThrow(BadRequestException);

    // Naviera puramente numérica
    await expect(
      useCase.execute('ship-1', { bl_number: 'COSU6349123450', issuer_name: '123456' }, companyId),
    ).rejects.toThrow(BadRequestException);

    // Aduana 235 (Aérea) incompatible con MARITIMO
    await expect(
      useCase.execute('ship-1', { destination_customs: '235', eta_date: '2026-12-20' }, companyId),
    ).rejects.toThrow(BadRequestException);

    // Fechas ETD y ETA requeridas al asignar B/L
    await expect(
      useCase.execute('ship-1', { bl_number: 'COSU6349123450', issuer_name: 'Maersk Line' }, companyId),
    ).rejects.toThrow(BadRequestException);

    // B/L duplicado en otro expediente
    (repo.findDuplicateBlNumber as jest.Mock).mockResolvedValueOnce('EXP-2026-0099');
    await expect(
      useCase.execute(
        'ship-1',
        {
          bl_number: 'COSU6349123450',
          issuer_name: 'Maersk Line',
          etd_date: '2026-12-01',
          eta_date: '2026-12-25',
        },
        companyId,
      ),
    ).rejects.toThrow(/EXP-2026-0099/);

    // Valida existencia y mandato activo de Agente de Aduanas
    repo.findBrokerById = jest.fn().mockResolvedValueOnce(null);
    await expect(
      useCase.execute('ship-1', { customs_broker_id: 'broker-missing' }, companyId),
    ).rejects.toThrow(/no existe en el catálogo SUNAT/i);

    repo.findBrokerById = jest.fn().mockResolvedValueOnce({
      id: 'broker-inactive',
      broker_code: '0123',
      business_name: 'Agencia Suspendida SAC',
      mandate_active: false,
    });
    await expect(
      useCase.execute('ship-1', { customs_broker_id: 'broker-inactive' }, companyId),
    ).rejects.toThrow(/mandato electrónico activo/i);

    repo.findBrokerById = jest.fn().mockResolvedValueOnce({
      id: 'broker-ok',
      broker_code: '0456',
      business_name: 'Agencia Callao Express SAC',
      jurisdiction: 'MARITIMA / AEREA DEL CALLAO',
      mandate_active: true,
    });
    await useCase.execute('ship-1', { customs_broker_id: 'broker-ok' }, companyId);
    expect(repo.updateShipmentDetails).toHaveBeenCalledWith(
      'ship-1',
      companyId,
      expect.objectContaining({ customsBrokerId: 'broker-ok' }),
    );

    // Rechaza aerolínea (LATAM) en embarque MARITIMO
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.EN_TRANSITO,
      transport_mode: 'MARITIMO',
      destination_customs: '118',
    });
    await expect(
      useCase.execute(
        'ship-1',
        {
          bl_number: 'COSU6349123450',
          issuer_name: 'LATAM Cargo',
          etd_date: '2026-12-01',
          eta_date: '2026-12-20',
        },
        companyId,
      ),
    ).rejects.toThrow(/aerolínea/i);

    // Rechaza agente con jurisdicción incompatible con Aduana 118 Callao
    repo.findBrokerById = jest.fn().mockResolvedValueOnce({
      id: 'broker-tacna',
      broker_code: '9999',
      business_name: 'Agencia Tacna Frontera',
      jurisdiction: 'TACNA',
      mandate_active: true,
    });
    await expect(
      useCase.execute('ship-1', { customs_broker_id: 'broker-tacna', destination_customs: '118' }, companyId),
    ).rejects.toThrow(/jurisdicción compatible/i);

    // Bloquea edición de B/L ya registrado cuando el expediente está ARRIBADO
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.ARRIBADO,
      transport_mode: 'MARITIMO',
      destination_customs: '118',
      documents: [{ document_type: 'TRA', document_number: 'COSU6349123450', issuer_name: 'Maersk' }],
    });
    await expect(
      useCase.execute(
        'ship-1',
        { bl_number: 'OTROBL999999', issuer_name: 'Maersk', etd_date: '2026-12-01', eta_date: '2026-12-20' },
        companyId,
      ),
    ).rejects.toThrow(/ya arribó/i);
  });

  it('AddShipmentDocumentUseCase syncs attached FAC document back to linked ImportOrder', async () => {
    const repo = makeRepoMock(ShipmentStatus.ARRIBADO);
    const useCase = new AddShipmentDocumentUseCase(repo);

    await useCase.execute(
      'ship-1',
      {
        document_type: 'FAC',
        document_number: 'INV-2026-01',
        issue_date: new Date('2026-12-09'),
        issuer_name: 'Silicon Valley Components Inc.',
        storage_url: 'data:application/pdf;base64,JVBERi0=',
      },
      companyId,
    );

    expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      companyId,
      expect.objectContaining({ stageIndex: 2, documentType: 'COMMERCIAL_INVOICE', documentNumber: 'INV-2026-01' }),
    );
  });

  it('AddShipmentDocumentUseCase rejects invalid doc number, empty issuer, future date, missing VUCE DR, and duplicates', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    (repo.findShipmentById as jest.Mock).mockResolvedValue({
      id: 'ship-1',
      status: ShipmentStatus.EN_TRANSITO,
      documents: [{ document_type: 'FAC', document_number: 'INV-001' }],
    });
    const useCase = new AddShipmentDocumentUseCase(repo);

    // Espacios / símbolos extraños
    await expect(
      useCase.execute(
        'ship-1',
        {
          document_type: 'FAC',
          document_number: 'invbaewujqwj9j´  ',
          issue_date: new Date('2026-12-09'),
          issuer_name: 'Proveedor SA',
          storage_url: 'data:application/pdf;base64,JVBERi0=',
        },
        companyId,
      ),
    ).rejects.toThrow(BadRequestException);

    // Emisor puramente numérico
    await expect(
      useCase.execute(
        'ship-1',
        {
          document_type: 'FAC',
          document_number: 'INV-2026-09',
          issue_date: new Date('2026-12-09'),
          issuer_name: '123456',
          storage_url: 'data:application/pdf;base64,JVBERi0=',
        },
        companyId,
      ),
    ).rejects.toThrow(BadRequestException);

    // VUCE DR obligatorio en AUT
    await expect(
      useCase.execute(
        'ship-1',
        {
          document_type: 'AUT',
          document_number: 'RES-2026-01',
          issue_date: new Date('2026-12-09'),
          issuer_name: 'MTC Perú',
          storage_url: 'data:application/pdf;base64,JVBERi0=',
        },
        companyId,
      ),
    ).rejects.toThrow(BadRequestException);

    // Duplicado en el mismo expediente
    await expect(
      useCase.execute(
        'ship-1',
        {
          document_type: 'FAC',
          document_number: 'INV-001',
          issue_date: new Date('2026-12-09'),
          issuer_name: 'Silicon Valley Inc',
          storage_url: 'data:application/pdf;base64,JVBERi0=',
        },
        companyId,
      ),
    ).rejects.toThrow(/ya se encuentra adjunto/i);
  });

  it('PrismaCustomsShipmentRepository enriches shipment list rows from linked order and TRA doc', async () => {
    const prismaMock: any = {
      customsShipment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'ship-1',
            shipment_number: 'EXP-2026-0004',
            status: 'EN_TRANSITO',
            destination_customs: '118',
            supplier: null,
            customs_broker: { business_name: 'Agencia Aduanera Lima' },
            documents: [{ document_type: 'TRA', document_number: 'COSU123456' }],
            orders: [
              {
                order_number: 'OC-PRUEBA-02',
                supplier_name: 'Silicon Valley Components Inc.',
                port_of_origin: 'USLAX',
                port_of_destination: 'PECLL',
              },
            ],
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const repo = new PrismaCustomsShipmentRepository(prismaMock);
    const result = await repo.listShipments({ companyId });

    expect(result.data[0].supplier_name).toBe('Silicon Valley Components Inc.');
    expect(result.data[0].origin_port).toBe('USLAX');
    expect(result.data[0].destination_port).toBe('PECLL');
    expect(result.data[0].transport_doc_number).toBe('COSU123456');
    expect(result.data[0].order_reference).toBe('OC-PRUEBA-02');
    expect(result.data[0].broker_name).toBe('Agencia Aduanera Lima');
  });

  it('syncLinkedOrderFromShipment uses exact ImportOrderDocument Prisma fields (order_id, stage_name, uploaded_by)', async () => {
    const prismaMock: any = {
      importOrder: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ord-1',
          current_stage_index: 1,
          current_stage: 'Aprobación / OC',
          status: 'APROBADA',
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      importOrderDocument: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'doc-ord-1' }),
      },
    };
    const repo = new PrismaCustomsShipmentRepository(prismaMock);

    await repo.syncLinkedOrderFromShipment('ship-1', companyId, {
      stageIndex: 3,
      stageName: 'Embarque',
      documentType: 'BL_GUIA_AEREA',
      documentNumber: 'GUIAPRUEBA02',
    });

    expect(prismaMock.importOrder.update).toHaveBeenCalledWith({
      where: { id: 'ord-1' },
      data: {
        current_stage_index: 3,
        current_stage: 'Embarque',
        status: 'EN_TRANSITO',
      },
    });
    expect(prismaMock.importOrderDocument.findFirst).toHaveBeenCalledWith({
      where: {
        order_id: 'ord-1',
        document_type: 'BL_GUIA_AEREA',
        document_number: 'GUIAPRUEBA02',
      },
    });
    expect(prismaMock.importOrderDocument.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        order_id: 'ord-1',
        stage_index: 3,
        stage_name: 'Embarque',
        document_type: 'BL_GUIA_AEREA',
        document_number: 'GUIAPRUEBA02',
        uploaded_by: 'Tránsito y Arribo',
      }),
    });
  });

  it('AddShipmentEventUseCase syncs AVISO_LLEGADA doc on stage 5 so Arribo checklist does not stay empty', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    const useCase = new AddShipmentEventUseCase(repo);

    await useCase.execute(
      'ship-1',
      {
        event_type: 'LLEGADA_MEDIO_TRANSPORTE',
        event_timestamp: '2026-12-08T10:00:00Z',
        event_value: 'Arribo de motonave al Terminal Callao',
        reference_code: 'MAN-2026-4581',
        registered_by: 'Operador',
      },
      companyId,
    );

    expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      companyId,
      expect.objectContaining({
        stageIndex: 5,
        stageName: 'Arribo',
        documentType: 'AVISO_LLEGADA',
        documentNumber: 'MAN-2026-4581',
      }),
    );
  });

  it('CustomsPrismaMapper.toDomainSummary maps shipmentNumber, supplierName, transportDocNumber and pendingDebtPen', () => {
    const summary = CustomsPrismaMapper.toDomainSummary({
      id: 'decl-1',
      dua_number: '118-2026-10-004200',
      customs_agency_code: '118',
      dispatch_mode: '00',
      numeration_date: new Date('2026-12-09'),
      cif_value_usd: 662.04,
      cif_value_pen: 2502.51,
      total_customs_taxes_pen: 553.8,
      status: 'LIQUIDADO',
      created_at: new Date('2026-12-09'),
      shipment_id: 'ship-uuid-1',
      shipment: {
        shipment_number: 'EXP-2026-0004',
        incoterm: 'FOB',
        supplier: { business_name: 'Silicon Valley Components Inc.', country_code: 'US' },
        documents: [{ document_type: 'TRA', document_number: 'GUIAPRUEBA02' }],
      },
      settlements: [
        { id: 's1', settlement_type: 'TIPO_0010_DECLARACION', settlement_number: 'C1', tax_code: '0010', amount_usd: 119, amount_pen: 450.45, status: 'PENDIENTE' },
        { id: 's2', settlement_type: 'TIPO_0026_MAYOR_VALOR', settlement_number: 'C2', tax_code: '0026', amount_usd: 27, amount_pen: 103.35, status: 'PAGADA' },
      ],
    });

    expect(summary.shipmentNumber).toBe('EXP-2026-0004');
    expect(summary.supplierName).toBe('Silicon Valley Components Inc.');
    expect(summary.transportDocNumber).toBe('GUIAPRUEBA02');
    expect(summary.dispatchMode).toBe('00');
    expect(summary.pendingDebtPen).toBe(450.45);
  });

  it('RegisterDuaWizardUseCase blocks non-arrived or unbrokered shipments and syncs stage 7 DAM_DUA on success', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.EN_TRANSITO,
      customs_broker_id: 'broker-1',
    });

    const customsRepo: any = {
      saveDeclarationWithItemsAndKardex: jest.fn(async (d: any) => new CustomsDeclarationEntity({ ...d.toPrimitives(), id: 'decl-1' })),
    };
    const settlementRepo: any = {
      createSettlements: jest.fn().mockResolvedValue([{ id: 's1', cda_number: '118260010' }]),
    };

    const wizard = new RegisterDuaWizardUseCase(customsRepo, repo, settlementRepo);
    const validDto: any = {
      shipment_id: 'ship-1',
      dua_number: '118-2026-10-004200',
      customs_agency_code: '118',
      regime_code: '10',
      dispatch_mode: '00',
      numeration_date: '2026-12-09T12:00:00Z',
      fob_value_usd: 538,
      freight_value_usd: 120,
      insurance_value_usd: 15,
      exchange_rate: 3.78,
      ad_valorem_rate: 0,
      items: [{ item_order: 1, hs_code: '8542310000', commercial_description: 'Microcontroladores', quantity: 100, fob_unit_usd: 5.38 }],
    };

    await expect(wizard.execute(validDto, companyId)).rejects.toThrow(BadRequestException);

    await expect(
      wizard.execute({ ...validDto, exchange_rate: 0.5 }, companyId),
    ).rejects.toThrow(/Tipo de Cambio SBS/i);

    await expect(
      wizard.execute(
        {
          ...validDto,
          items: [{ ...validDto.items[0], net_weight_kg: 50, gross_weight_kg: 40 }],
        },
        companyId,
      ),
    ).rejects.toThrow(/peso bruto/i);

    // Con expediente ARRIBADO y Agente asignado, numera DAM y sincroniza etapa 7
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.ARRIBADO,
      customs_broker_id: 'broker-1',
      declarations: [],
    });

    await wizard.execute(validDto, companyId);
    expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      companyId,
      expect.objectContaining({ stageIndex: 7, stageName: 'DAM', documentType: 'DAM_DUA', documentNumber: '118-2026-10-004200' }),
    );
  });

  it('UpdateShipmentUseCase cubre validaciones adicionales de estado, jurisdicción, vía aérea y fechas', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    repo.findBrokerById = jest.fn().mockResolvedValue({
      id: 'b-nac',
      broker_code: '0014',
      business_name: 'DHL Aduanas',
      jurisdiction: 'NACIONAL',
      mandate_active: true,
    });
    const uc = new UpdateShipmentUseCase(repo);

    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce(null);
    await expect(uc.execute('ship-missing', { destination_customs: '118' }, companyId)).rejects.toThrow(/no encontrado/i);

    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.COSTEADO });
    await expect(uc.execute('ship-1', { destination_customs: '118' }, companyId)).rejects.toThrow(/COSTEADO/i);

    await expect(uc.execute('ship-1', {}, companyId)).rejects.toThrow(/al menos un dato/i);

    // Jurisdicciones 235, 019, 172 y NACIONAL
    await expect(uc.execute('ship-1', { customs_broker_id: 'b-nac', destination_customs: '118' }, companyId)).resolves.toBeDefined();
    (repo.findBrokerById as jest.Mock).mockResolvedValueOnce({ id: 'b2', business_name: 'Ag', jurisdiction: 'TACNA', mandate_active: true });
    await expect(uc.execute('ship-1', { customs_broker_id: 'b2', destination_customs: '235', etd_date: '2026-12-01' }, companyId)).rejects.toThrow(/235/);

    // Vía marítima rechaza formato AWB
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({
      id: 'ship-mar',
      status: ShipmentStatus.EN_TRANSITO,
      transport_mode: 'MARITIMO',
      destination_customs: '118',
    });
    await expect(
      uc.execute('ship-mar', { bl_number: '074-12345678', issuer_name: 'Maersk Line', etd_date: '2026-12-01', eta_date: '2026-12-05' }, companyId),
    ).rejects.toThrow(/formato AWB/i);

    // Vía aérea: rechaza 118, AWB corto, naviera marítima, fecha inválida y ETD muy antiguo
    (repo.findShipmentById as jest.Mock).mockResolvedValue({
      id: 'ship-air',
      shipment_number: 'EXP-AIR',
      status: ShipmentStatus.EN_TRANSITO,
      transport_mode: 'AEREO',
      destination_customs: '235',
      orders: [{ issue_date: '2026-12-01' }],
    });
    await expect(uc.execute('ship-air', { destination_customs: '118' }, companyId)).rejects.toThrow(/118/);
    await expect(uc.execute('ship-air', { bl_number: 'AWB123', issuer_name: 'LATAM Cargo', etd_date: '2026-12-01', eta_date: '2026-12-05' }, companyId)).rejects.toThrow(/mínimo 8 caracteres/i);
    await expect(uc.execute('ship-air', { bl_number: '074-12345678', issuer_name: 'Maersk Line', etd_date: '2026-12-01', eta_date: '2026-12-05' }, companyId)).rejects.toThrow(/naviera marítima/i);
    await expect(uc.execute('ship-air', { etd_date: 'not-a-date' }, companyId)).rejects.toThrow(/formato válido/i);
    await expect(uc.execute('ship-air', { etd_date: '2020-01-01', eta_date: '2026-12-05' }, companyId)).rejects.toThrow(/coherente/i);

    // Expediente ARRIBADO bloquea cambio de naviera y ETD
    (repo.findShipmentById as jest.Mock).mockResolvedValue({
      id: 'ship-arr',
      status: ShipmentStatus.ARRIBADO,
      transport_mode: 'MARITIMO',
      etd_date: new Date('2026-12-01'),
      documents: [{ document_type: 'TRA', document_number: 'COSU6349123450', issuer_name: 'Maersk' }],
    });
    await expect(uc.execute('ship-arr', { issuer_name: 'MSC' }, companyId)).rejects.toThrow(/naviera o aerolínea/i);
    await expect(uc.execute('ship-arr', { etd_date: '2026-12-02' }, companyId)).rejects.toThrow(/ETD/i);

    // Agentes Tumbes (019) y Tacna (172)
    (repo.findShipmentById as jest.Mock).mockResolvedValue({
      id: 'ship-land',
      status: ShipmentStatus.EN_TRANSITO,
      transport_mode: 'TERRESTRE',
    });
    (repo.findBrokerById as jest.Mock).mockResolvedValueOnce({ id: 'b-t', business_name: 'Ag', jurisdiction: 'LIMA', mandate_active: true });
    await expect(uc.execute('ship-land', { customs_broker_id: 'b-t', destination_customs: '019' }, companyId)).rejects.toThrow(/019/);
    (repo.findBrokerById as jest.Mock).mockResolvedValueOnce({ id: 'b-tac', business_name: 'Ag', jurisdiction: 'LIMA', mandate_active: true });
    await expect(uc.execute('ship-land', { customs_broker_id: 'b-tac', destination_customs: '172' }, companyId)).rejects.toThrow(/172/);
  });

  it('AddShipmentEventUseCase cubre hitos restantes, duplicados y validaciones de secuencia', async () => {
    const repo = makeRepoMock(ShipmentStatus.BORRADOR);
    const uc = new AddShipmentEventUseCase(repo);

    await expect(
      uc.execute('ship-1', { event_type: 'ZARPE', event_timestamp: 'fecha-mala' as any }, companyId),
    ).rejects.toThrow(/no es válida/i);

    // ZARPE -> EN_TRANSITO + Etapa 3
    await uc.execute('ship-1', { event_type: 'ZARPE', event_timestamp: '2026-12-02T10:00:00Z' }, companyId);
    expect(repo.updateShipmentStatus).toHaveBeenCalledWith('ship-1', companyId, ShipmentStatus.EN_TRANSITO);

    // NUMERACION -> EN_DESPACHO + Etapa 7, CANAL_ASIGNADO -> 8, PAGO_TRIBUTOS -> 9, LEVANTE -> CON_LEVANTE + 10, RETIRO_MERCANCIA -> 11
    for (const [ev, idx] of [
      ['NUMERACION', 7],
      ['CANAL_ASIGNADO', 8],
      ['PAGO_TRIBUTOS', 9],
      ['LEVANTE', 10],
      ['RETIRO_MERCANCIA', 11],
    ] as const) {
      (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({
        id: 'ship-1',
        shipment_number: 'EXP-2026-0004',
        status: ShipmentStatus.ARRIBADO,
        events: [],
        documents: [{ document_type: 'TRA' }],
      });
      await uc.execute('ship-1', { event_type: ev, event_timestamp: '2026-12-09T10:00:00Z' }, companyId);
      expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalledWith('ship-1', companyId, expect.objectContaining({ stageIndex: idx }));
    }

    // TERMINO_DESCARGA válido y duplicados
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.ARRIBADO,
      events: [{ event_type: 'LLEGADA_MEDIO_TRANSPORTE', event_timestamp: '2026-12-08T08:00:00Z' }],
      documents: [{ document_type: 'TRA' }],
    });
    await uc.execute(
      'ship-1',
      {
        event_type: 'TERMINO_DESCARGA',
        event_timestamp: '2026-12-08T12:00:00Z',
        event_value: 'Descarga completada sin daños',
        reference_code: 'MAN-2026-4581',
      },
      companyId,
    );
    expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      companyId,
      expect.objectContaining({ stageIndex: 6, documentType: 'OTRO' }),
    );

    // Estado cerrado rechaza hitos distintos a REGULARIZACION
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.COSTEADO, events: [] });
    await expect(uc.execute('ship-1', { event_type: 'ZARPE', event_timestamp: '2026-12-08T10:00:00Z' }, companyId)).rejects.toThrow(/COSTEADO/);

    // LLEGADA_MEDIO_TRANSPORTE sin documento TRA
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.EN_TRANSITO, events: [], documents: [] });
    await expect(
      uc.execute('ship-1', { event_type: 'LLEGADA_MEDIO_TRANSPORTE', event_timestamp: '2026-12-08T10:00:00Z', event_value: 'Arribo nave Callao', reference_code: 'MAN-2026-1' }, companyId),
    ).rejects.toThrow(/B\/L o Guía Aérea/i);

    // TERMINO_DESCARGA anterior a arribo
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({
      id: 'ship-1',
      status: ShipmentStatus.ARRIBADO,
      events: [{ event_type: 'ARRIBO', event_timestamp: '2026-12-08T10:00:00Z' }],
      documents: [{ document_type: 'TRA' }],
    });
    await expect(
      uc.execute('ship-1', { event_type: 'TERMINO_DESCARGA', event_timestamp: '2026-12-08T08:00:00Z', event_value: 'Descarga en terminal Callao', reference_code: 'MAN-2026-1' }, companyId),
    ).rejects.toThrow(/anterior a la Llegada/i);

    // Duplicados de EMBARQUE, ARRIBO, TERMINO_DESCARGA y código de referencia inválido
    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.EN_TRANSITO, events: [{ event_type: 'EMBARQUE' }] });
    await expect(uc.execute('ship-1', { event_type: 'ZARPE', event_timestamp: '2026-12-08T10:00:00Z' }, companyId)).rejects.toThrow(/ya fue registrado/i);

    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.ARRIBADO, events: [{ event_type: 'ARRIBO' }] });
    await expect(uc.execute('ship-1', { event_type: 'ARRIBO', event_timestamp: '2026-12-08T10:00:00Z' }, companyId)).rejects.toThrow(/ya fue registrado/i);

    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.ARRIBADO, events: [{ event_type: 'TERMINO_DESCARGA' }] });
    await expect(uc.execute('ship-1', { event_type: 'TERMINO_DESCARGA', event_timestamp: '2026-12-08T10:00:00Z' }, companyId)).rejects.toThrow(/ya fue registrado/i);

    (repo.findShipmentById as jest.Mock).mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.ARRIBADO, events: [] });
    await expect(uc.execute('ship-1', { event_type: 'NOTA', event_timestamp: '2026-12-08T10:00:00Z', reference_code: 'x' }, companyId)).rejects.toThrow(/código de referencia/i);
  });
});
