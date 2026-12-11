import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { CreateShipmentUseCase } from '../../../src/modules/customs/application/use-cases/createShipmentUseCase';
import { CustomsShipmentController } from '../../../src/modules/customs/infrastructure/controllers/customsShipmentController';
import { ShipmentStatus } from '../../../src/modules/customs/domain/enums/shipmentStatus.enum';
import type { ICustomsShipmentRepositoryPort } from '../../../src/modules/customs/domain/ports/customsShipmentRepositoryPort';

describe('CP-IMP-05 | Generar Expediente Aduanero', () => {
  let useCase: CreateShipmentUseCase;
  let controller: CustomsShipmentController;
  let mockShipmentRepo: jest.Mocked<ICustomsShipmentRepositoryPort>;

  beforeEach(() => {
    mockShipmentRepo = {
      createShipment: jest.fn(),
      updateShipmentStatus: jest.fn(),
      findShipmentById: jest.fn(),
      findShipmentByNumber: jest.fn(),
      listShipments: jest.fn(),
      addDocument: jest.fn(),
      addEvent: jest.fn(),
      getShipmentEvents: jest.fn(),
      getShipmentDocuments: jest.fn(),
    };
    useCase = new CreateShipmentUseCase(mockShipmentRepo);
    controller = new CustomsShipmentController(useCase, {} as any, {} as any, {} as any, {} as any);
  });

  it('CP-IMP-05-01 | Escenario principal: apertura expediente aduanero y registra evento CREACION_EXPEDIENTE', async () => {
    mockShipmentRepo.findShipmentByNumber.mockResolvedValue(null);
    mockShipmentRepo.createShipment.mockResolvedValue({
      id: 'ship-123',
      company_id: 'comp-1',
      shipment_number: 'EXP-2026-0001',
      incoterm: 'FOB',
      origin_country_code: 'CN',
      status: ShipmentStatus.BORRADOR,
    });
    mockShipmentRepo.addEvent.mockResolvedValue({ id: 'evt-1' });

    const result = await controller.createShipment('comp-1', {
      shipment_number: 'EXP-2026-0001',
      incoterm: 'FOB',
      currency_code: 'USD',
      transport_mode: 'MARITIMO',
      origin_country_code: 'CN',
    });

    expect(result.id).toBe('ship-123');
    expect(mockShipmentRepo.addEvent).toHaveBeenCalledWith(
      expect.objectContaining({ shipmentId: 'ship-123', eventType: 'CREACION_EXPEDIENTE' }),
    );
  });

  it('CP-IMP-05-02 | Escenario de error: rechaza expediente duplicado (409) o solicitud sin companyId (401)', async () => {
    mockShipmentRepo.findShipmentByNumber.mockResolvedValue({ id: 'existing', shipment_number: 'EXP-2026-0001' });

    await expect(useCase.execute({ shipment_number: 'EXP-2026-0001' }, 'comp-1')).rejects.toThrow(ConflictException);
    expect(mockShipmentRepo.createShipment).not.toHaveBeenCalled();

    await expect(controller.createShipment(undefined as any, { shipment_number: 'EXP-2026-0002' })).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
