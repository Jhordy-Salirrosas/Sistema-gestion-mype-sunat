import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AddShipmentEventUseCase } from '../../../src/modules/customs/application/use-cases/addShipmentEventUseCase';
import { ShipmentStatus } from '../../../src/modules/customs/domain/enums/shipmentStatus.enum';

function createRepoMock() {
  return {
    findShipmentById: jest.fn().mockResolvedValue({
      id: 'sh1',
      shipment_number: 'EXP-1',
      status: ShipmentStatus.BORRADOR,
      etd_date: '2026-10-01',
      transport_doc_number: 'COSU123456',
      documents: [{ document_type: 'TRA' }],
      events: [],
    }),
    addEvent: jest.fn().mockResolvedValue({ id: 'ev1' }),
    updateShipmentStatus: jest.fn().mockResolvedValue({}),
    syncLinkedOrderFromShipment: jest.fn().mockResolvedValue(undefined),
  };
}

describe('AddShipmentEventUseCase (ramas completas)', () => {
  it('valida expediente, fecha, estados cerrados y duplicados de hitos', async () => {
    const repo = createRepoMock();
    const uc = new AddShipmentEventUseCase(repo as never);

    repo.findShipmentById.mockResolvedValueOnce(null);
    await expect(uc.execute('sh1', { event_type: 'ZARPE', event_timestamp: '2026-10-02' } as never, 'c1')).rejects.toThrow(NotFoundException);

    await expect(uc.execute('sh1', { event_type: 'ZARPE', event_timestamp: 'invalid' } as never, 'c1')).rejects.toThrow(BadRequestException);

    const future = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    await expect(uc.execute('sh1', { event_type: 'ZARPE', event_timestamp: future } as never, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.COSTEADO });
    await expect(uc.execute('sh1', { event_type: 'ZARPE', event_timestamp: '2026-10-02' } as never, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.EN_TRANSITO });
    await expect(uc.execute('sh1', { event_type: 'LEVANTE', event_timestamp: '2026-10-02' } as never, 'c1')).rejects.toThrow(BadRequestException);

    // Duplicados
    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.EN_TRANSITO, events: [{ event_type: 'ZARPE' }] });
    await expect(uc.execute('sh1', { event_type: 'EMBARQUE', event_timestamp: '2026-10-02' } as never, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.ARRIBADO, events: [{ event_type: 'ARRIBO' }] });
    await expect(uc.execute('sh1', { event_type: 'LLEGADA_MEDIO_TRANSPORTE', event_timestamp: '2026-10-02' } as never, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.ARRIBADO, events: [{ event_type: 'TERMINO_DESCARGA' }] });
    await expect(uc.execute('sh1', { event_type: 'TERMINO_DESCARGA', event_timestamp: '2026-10-02' } as never, 'c1')).rejects.toThrow(BadRequestException);

    // Descarga sin arribo previo
    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.EN_TRANSITO, events: [] });
    await expect(uc.execute('sh1', { event_type: 'TERMINO_DESCARGA', event_timestamp: '2026-10-02' } as never, 'c1')).rejects.toThrow(BadRequestException);

    // Llegada sin B/L
    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.EN_TRANSITO, documents: [], transport_doc_number: null });
    await expect(uc.execute('sh1', { event_type: 'LLEGADA_MEDIO_TRANSPORTE', event_timestamp: '2026-10-02' } as never, 'c1')).rejects.toThrow(BadRequestException);

    // Llegada anterior al ETD
    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.EN_TRANSITO, etd_date: '2026-10-10', documents: [{ document_type: 'TRA' }] });
    await expect(uc.execute('sh1', { event_type: 'ARRIBO', event_timestamp: '2026-10-01' } as never, 'c1')).rejects.toThrow(BadRequestException);

    // Descarga anterior al arribo
    repo.findShipmentById.mockResolvedValueOnce({
      id: 'sh1',
      status: ShipmentStatus.ARRIBADO,
      events: [{ event_type: 'ARRIBO', event_timestamp: '2026-10-10T10:00:00Z' }],
    });
    await expect(uc.execute('sh1', { event_type: 'TERMINO_DESCARGA', event_timestamp: '2026-10-09T10:00:00Z' } as never, 'c1')).rejects.toThrow(BadRequestException);

    // Validación de event_value y reference_code
    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.EN_TRANSITO, documents: [{ document_type: 'TRA' }] });
    await expect(uc.execute('sh1', { event_type: 'LLEGADA_MEDIO_TRANSPORTE', event_timestamp: '2026-10-02', event_value: 'corto' } as never, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.EN_TRANSITO, documents: [{ document_type: 'TRA' }] });
    await expect(uc.execute('sh1', { event_type: 'LLEGADA_MEDIO_TRANSPORTE', event_timestamp: '2026-10-02', event_value: '12345678901' } as never, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: ShipmentStatus.EN_TRANSITO, documents: [{ document_type: 'TRA' }] });
    await expect(uc.execute('sh1', { event_type: 'LLEGADA_MEDIO_TRANSPORTE', event_timestamp: '2026-10-02', event_value: 'Arribo al puerto del Callao', reference_code: 'AB' } as never, 'c1')).rejects.toThrow(BadRequestException);

    await expect(uc.execute('sh1', { event_type: 'ZARPE', event_timestamp: '2026-10-02', reference_code: 'AB' } as never, 'c1')).rejects.toThrow(BadRequestException);
  });

  it('ejecuta transiciones para ZARPE, LLEGADA_MEDIO_TRANSPORTE, TERMINO_DESCARGA, NUMERACION, CANAL_ASIGNADO, PAGO_TRIBUTOS, LEVANTE y RETIRO_MERCANCIA', async () => {
    const repo = createRepoMock();
    const uc = new AddShipmentEventUseCase(repo as never);

    await uc.execute('sh1', { event_type: 'ZARPE', event_timestamp: '2026-10-02', reference_code: 'REF-001' } as never, 'c1');
    await uc.execute('sh1', { event_type: 'LLEGADA_MEDIO_TRANSPORTE', event_timestamp: '2026-10-05', event_value: 'Nave atracada en muelle sur', reference_code: 'MAN-2026-1' } as never, 'c1');

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', shipment_number: 'EXP-1', status: ShipmentStatus.ARRIBADO, events: [] });
    await uc.execute('sh1', { event_type: 'TERMINO_DESCARGA', event_timestamp: '2026-10-06', event_value: 'Descarga completa sin daños', reference_code: 'MAN-2026-2' } as never, 'c1');

    await uc.execute('sh1', { event_type: 'NUMERACION', event_timestamp: '2026-10-07' } as never, 'c1');
    await uc.execute('sh1', { event_type: 'CANAL_ASIGNADO', event_timestamp: '2026-10-07' } as never, 'c1');
    await uc.execute('sh1', { event_type: 'PAGO_TRIBUTOS', event_timestamp: '2026-10-08' } as never, 'c1');

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', shipment_number: 'EXP-1', status: ShipmentStatus.EN_DESPACHO, events: [] });
    await uc.execute('sh1', { event_type: 'LEVANTE', event_timestamp: '2026-10-09' } as never, 'c1');

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', shipment_number: 'EXP-1', status: ShipmentStatus.CON_LEVANTE, events: [] });
    await uc.execute('sh1', { event_type: 'RETIRO_MERCANCIA', event_timestamp: '2026-10-10' } as never, 'c1');

    expect(repo.addEvent).toHaveBeenCalledTimes(8);
    expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalledTimes(8);
  });
});
