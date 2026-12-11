import { BadRequestException } from '@nestjs/common';
import { AddShipmentEventUseCase } from '../../../src/modules/customs/application/use-cases/addShipmentEventUseCase';
import { AddShipmentDocumentUseCase } from '../../../src/modules/customs/application/use-cases/addShipmentDocumentUseCase';
import { UpdateShipmentUseCase } from '../../../src/modules/customs/application/use-cases/updateShipmentUseCase';
import { ShipmentStatus } from '../../../src/modules/customs/domain/enums/shipmentStatus.enum';
import { type ICustomsShipmentRepositoryPort } from '../../../src/modules/customs/domain/ports/customsShipmentRepositoryPort';

describe('CP-IMP-06 | Gestionar Expediente en Tránsito y Arribo', () => {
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
    updateShipmentDetails: jest.fn().mockResolvedValue({ id: 'ship-1', transport_doc_number: 'COSU6349123450' }),
    syncLinkedOrderFromShipment: jest.fn().mockResolvedValue(undefined),
  });

  it('CP-IMP-06-01 | Escenario principal: registra evento de arribo (EN_TRANSITO -> ARRIBADO) y sincroniza Etapa 5 de OC', async () => {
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

  it('CP-IMP-06-02 | Escenario alternativo: actualiza logística B/L-ETA y adjunta documento VUCE válido', async () => {
    const repo = makeRepoMock(ShipmentStatus.BORRADOR);
    const updateUseCase = new UpdateShipmentUseCase(repo);
    const docUseCase = new AddShipmentDocumentUseCase(repo);

    const updated = await updateUseCase.execute(
      'ship-1',
      {
        bl_number: 'COSU6349123450',
        issuer_name: 'COSCO SHIPPING',
        eta_date: '2026-12-20T00:00:00Z',
      },
      companyId,
    );
    expect(updated.transport_doc_number).toBe('COSU6349123450');

    const doc = await docUseCase.execute(
      'ship-1',
      {
        document_type: 'FAC',
        document_number: 'INV-2026-009',
        storage_url: 'data:application/pdf;base64,abc',
        issue_date: '2026-12-02',
        issuer_name: 'Proveedor Exterior',
      } as any,
      companyId,
    );
    expect(doc.id).toBe('doc-1');
  });

  it('CP-IMP-06-03 | Escenario de error: rechaza evento fuera de secuencia (TERMINO_DESCARGA sin arribo)', async () => {
    const repo = makeRepoMock(ShipmentStatus.EN_TRANSITO);
    const useCase = new AddShipmentEventUseCase(repo);

    await expect(
      useCase.execute(
        'ship-1',
        {
          event_type: 'TERMINO_DESCARGA',
          event_timestamp: '2026-12-08T10:00:00Z',
          event_value: 'Descarga completa en puerto',
          reference_code: 'MAN-2026-4581',
        },
        companyId,
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
