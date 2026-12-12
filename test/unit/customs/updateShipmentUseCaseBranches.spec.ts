import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UpdateShipmentUseCase } from '../../../src/modules/customs/application/use-cases/updateShipmentUseCase';

function createRepoMock() {
  return {
    findShipmentById: jest.fn().mockResolvedValue({
      id: 'sh1',
      status: 'EN_TRANSITO',
      transport_mode: 'MARITIMO',
      destination_customs: '118',
      etd_date: '2026-10-01',
      eta_date: '2026-10-20',
      documents: [],
      orders: [],
    }),
    findBrokerById: jest.fn().mockResolvedValue({
      id: 'b1',
      business_name: 'Agencia Callao',
      mandate_active: true,
      jurisdiction: 'MARITIMA / AEREA DEL CALLAO',
    }),
    findDuplicateBlNumber: jest.fn().mockResolvedValue(null),
    updateShipmentDetails: jest.fn().mockResolvedValue({ id: 'sh1', updated: true }),
    syncLinkedOrderFromShipment: jest.fn().mockResolvedValue(undefined),
  };
}

describe('UpdateShipmentUseCase (ramas completas)', () => {
  it('valida existencia, estado editable, campos vacíos y bloqueo post-arribo', async () => {
    const repo = createRepoMock();
    const uc = new UpdateShipmentUseCase(repo as never);

    repo.findShipmentById.mockResolvedValueOnce(null);
    await expect(uc.execute('sh1', {}, 'c1')).rejects.toThrow(NotFoundException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: 'COSTEADO' });
    await expect(uc.execute('sh1', { bl_number: 'COSU123456' }, 'c1')).rejects.toThrow(BadRequestException);

    await expect(uc.execute('sh1', {}, 'c1')).rejects.toThrow(BadRequestException);

    // Post-arribo bloqueos
    const arrived = {
      id: 'sh1',
      status: 'ARRIBADO',
      transport_mode: 'MARITIMO',
      destination_customs: '118',
      etd_date: '2026-10-01',
      eta_date: '2026-10-20',
      documents: [{ document_type: 'TRA', document_number: 'COSU111111', issuer_name: 'Maersk' }],
    };
    repo.findShipmentById.mockResolvedValueOnce(arrived);
    await expect(uc.execute('sh1', { bl_number: 'COSU222222' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce(arrived);
    await expect(uc.execute('sh1', { issuer_name: 'MSC' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce(arrived);
    await expect(uc.execute('sh1', { etd_date: '2026-10-02' }, 'c1')).rejects.toThrow(BadRequestException);
  });

  it('valida aduana, agente de aduanas, formato B/L / AWB, naviera/aerolínea y fechas', async () => {
    const repo = createRepoMock();
    const uc = new UpdateShipmentUseCase(repo as never);

    // Aduana incompatible marítimo/aéreo
    await expect(uc.execute('sh1', { destination_customs: '235' }, 'c1')).rejects.toThrow(BadRequestException);
    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: 'EN_TRANSITO', transport_mode: 'AEREO', destination_customs: '235' });
    await expect(uc.execute('sh1', { destination_customs: '118' }, 'c1')).rejects.toThrow(BadRequestException);

    // Agente: no existe, sin mandato, jurisdicción incompatible (118, 235, 019, 172)
    repo.findBrokerById.mockResolvedValueOnce(null);
    await expect(uc.execute('sh1', { customs_broker_id: 'b1' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findBrokerById.mockResolvedValueOnce({ id: 'b1', business_name: 'Ag', mandate_active: false });
    await expect(uc.execute('sh1', { customs_broker_id: 'b1' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findBrokerById.mockResolvedValueOnce({ id: 'b1', business_name: 'Ag', mandate_active: true, jurisdiction: 'TACNA' });
    await expect(uc.execute('sh1', { customs_broker_id: 'b1', destination_customs: '118' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findBrokerById.mockResolvedValueOnce({ id: 'b1', business_name: 'Ag', mandate_active: true, jurisdiction: 'TUMBES' });
    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: 'EN_TRANSITO', transport_mode: 'AEREO', destination_customs: '235' });
    await expect(uc.execute('sh1', { customs_broker_id: 'b1' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findBrokerById.mockResolvedValueOnce({ id: 'b1', business_name: 'Ag', mandate_active: true, jurisdiction: 'LIMA' });
    await expect(uc.execute('sh1', { customs_broker_id: 'b1', destination_customs: '019' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findBrokerById.mockResolvedValueOnce({ id: 'b1', business_name: 'Ag', mandate_active: true, jurisdiction: 'LIMA' });
    await expect(uc.execute('sh1', { customs_broker_id: 'b1', destination_customs: '172' }, 'c1')).rejects.toThrow(BadRequestException);

    // BL con espacios, corto, AWB en marítimo, sin emisor, duplicado
    await expect(uc.execute('sh1', { bl_number: 'COSU 1234' }, 'c1')).rejects.toThrow(BadRequestException);
    await expect(uc.execute('sh1', { bl_number: 'AB12' }, 'c1')).rejects.toThrow(BadRequestException);
    await expect(uc.execute('sh1', { bl_number: '074-12345678' }, 'c1')).rejects.toThrow(BadRequestException);
    await expect(uc.execute('sh1', { bl_number: 'COSU123456' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findDuplicateBlNumber.mockResolvedValueOnce('EXP-999');
    await expect(uc.execute('sh1', { bl_number: 'COSU123456', issuer_name: 'Maersk' }, 'c1')).rejects.toThrow(BadRequestException);

    // Aéreo AWB corto y naviera en aéreo
    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: 'EN_TRANSITO', transport_mode: 'AEREO', destination_customs: '235' });
    await expect(uc.execute('sh1', { bl_number: 'AWB123' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: 'EN_TRANSITO', transport_mode: 'AEREO', destination_customs: '235' });
    await expect(uc.execute('sh1', { bl_number: '074-12345678', issuer_name: 'Maersk' }, 'c1')).rejects.toThrow(BadRequestException);

    // Issuer inválido (corto, solo números, aerolínea en marítimo)
    await expect(uc.execute('sh1', { issuer_name: 'AB' }, 'c1')).rejects.toThrow(BadRequestException);
    await expect(uc.execute('sh1', { issuer_name: '12345' }, 'c1')).rejects.toThrow(BadRequestException);
    await expect(uc.execute('sh1', { issuer_name: 'LATAM Cargo' }, 'c1')).rejects.toThrow(BadRequestException);

    // Fechas inválidas, faltantes con BL, ETA < ETD, ETD > 1 año antes de la orden
    await expect(uc.execute('sh1', { etd_date: 'invalid-date' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({ id: 'sh1', status: 'EN_TRANSITO', transport_mode: 'MARITIMO', etd_date: null, eta_date: null });
    await expect(uc.execute('sh1', { bl_number: 'COSU123456', issuer_name: 'Cosco' }, 'c1')).rejects.toThrow(BadRequestException);

    await expect(uc.execute('sh1', { etd_date: '2026-10-20', eta_date: '2026-10-01' }, 'c1')).rejects.toThrow(BadRequestException);

    repo.findShipmentById.mockResolvedValueOnce({
      id: 'sh1',
      status: 'EN_TRANSITO',
      transport_mode: 'MARITIMO',
      orders: [{ issue_date: '2026-10-01' }],
    });
    await expect(uc.execute('sh1', { etd_date: '2024-01-01', eta_date: '2026-10-20' }, 'c1')).rejects.toThrow(BadRequestException);

    // Guardado exitoso con BL y syncLinkedOrderFromShipment
    const ok = await uc.execute('sh1', {
      customs_broker_id: 'b1',
      destination_customs: '118',
      bl_number: 'COSU6349123450',
      issuer_name: 'COSCO Shipping',
      etd_date: '2026-10-01',
      eta_date: '2026-10-25',
    }, 'c1');
    expect(ok.updated).toBe(true);
    expect(repo.syncLinkedOrderFromShipment).toHaveBeenCalled();

    // Limpieza de agente (null) sin repo.updateShipmentDetails
    const repoMin = { findShipmentById: jest.fn().mockResolvedValue({ id: 'sh1', status: 'EN_TRANSITO' }) };
    const ucMin = new UpdateShipmentUseCase(repoMin as never);
    await expect(ucMin.execute('sh1', { customs_broker_id: null }, 'c1')).resolves.toEqual({ id: 'sh1', status: 'EN_TRANSITO' });
  });
});
