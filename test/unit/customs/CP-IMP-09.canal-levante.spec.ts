import { BadRequestException } from '@nestjs/common';
import { AssignDeclarationChannelUseCase } from '../../../src/modules/customs/application/use-cases/assignDeclarationChannelUseCase';
import { GrantDeclarationReleaseUseCase } from '../../../src/modules/customs/application/use-cases/grantDeclarationReleaseUseCase';
import { CustomsDeclarationEntity } from '../../../src/modules/customs/domain/entities/customsDeclarationEntity';
import { SettlementStatus } from '../../../src/modules/customs/domain/enums/settlementStatus.enum';
import { ShipmentStatus } from '../../../src/modules/customs/domain/enums/shipmentStatus.enum';
import type { ICustomsRepositoryPort } from '../../../src/modules/customs/domain/ports/customsRepositoryPort';
import type { ICustomsSettlementRepositoryPort } from '../../../src/modules/customs/domain/ports/customsSettlementRepositoryPort';
import type { ICustomsShipmentRepositoryPort } from '../../../src/modules/customs/domain/ports/customsShipmentRepositoryPort';

const makeDeclaration = (channel: string = 'PENDIENTE') =>
  new CustomsDeclarationEntity({
    id: 'decl-1',
    companyId: 'comp-1',
    shipmentId: 'ship-1',
    duaNumber: '118-2026-10-004200',
    customsAgencyCode: '118',
    regimeCode: '10',
    dispatchMode: '00',
    channel,
    numerationDate: new Date('2026-12-10T12:00:00Z'),
    fobValueUsd: 538,
    freightValueUsd: 120,
    insuranceValueUsd: 15,
    cifValueUsd: 673,
    exchangeRate: 3.82,
    cifValuePen: 2570.86,
    adValoremRate: 0,
    adValoremAmountPen: 0,
    igvRate: 16,
    ipmRate: 2,
    igvIpmAmountPen: 462.75,
    perceptionRate: 3.5,
    perceptionAmountPen: 106.18,
    totalCustomsTaxesPen: 568.93,
    status: 'LIQUIDADO',
  });

describe('CP-IMP-09 | Control de Canal SUNAT y Levante Autorizado', () => {
  let customsRepo: jest.Mocked<ICustomsRepositoryPort>;
  let shipmentRepo: jest.Mocked<ICustomsShipmentRepositoryPort>;
  let settlementRepo: jest.Mocked<ICustomsSettlementRepositoryPort>;
  let assignChannelUseCase: AssignDeclarationChannelUseCase;
  let grantReleaseUseCase: GrantDeclarationReleaseUseCase;

  beforeEach(() => {
    customsRepo = {
      saveDeclarationWithItemsAndKardex: jest.fn(),
      findDeclarationById: jest.fn(),
      findDeclarationsByCompany: jest.fn(),
      findKardexMovementsByCompany: jest.fn(),
      findLatestKardexMovementByItem: jest.fn(),
      registerKardexMovements: jest.fn(),
      updateDeclarationChannel: jest.fn().mockResolvedValue(undefined),
    };
    shipmentRepo = {
      createShipment: jest.fn(),
      updateShipmentStatus: jest.fn().mockResolvedValue({}),
      findShipmentById: jest.fn(),
      findShipmentByNumber: jest.fn(),
      listShipments: jest.fn(),
      addDocument: jest.fn(),
      addEvent: jest.fn().mockResolvedValue({}),
      getShipmentEvents: jest.fn(),
      getShipmentDocuments: jest.fn(),
      syncLinkedOrderFromShipment: jest.fn().mockResolvedValue(undefined),
    };
    settlementRepo = {
      createSettlements: jest.fn(),
      findSettlementById: jest.fn(),
      findSettlementsByDeclarationId: jest.fn(),
      findPendingSettlementsByCompany: jest.fn(),
      registerSettlementPayment: jest.fn(),
    };
    assignChannelUseCase = new AssignDeclarationChannelUseCase(customsRepo, shipmentRepo, settlementRepo);
    grantReleaseUseCase = new GrantDeclarationReleaseUseCase(customsRepo, shipmentRepo, settlementRepo);
  });

  it('CP-IMP-09-01 | Escenario principal: asigna Canal VERDE con CDA pagado y otorga Levante automático (Etapa 10)', async () => {
    customsRepo.findDeclarationById.mockResolvedValue(makeDeclaration('PENDIENTE'));
    shipmentRepo.findShipmentById.mockResolvedValue({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.EN_DESPACHO,
    });
    settlementRepo.findSettlementsByDeclarationId.mockResolvedValue([
      { id: 'set-1', status: SettlementStatus.PAGADA, amount_pen: 568.93 },
    ]);

    const res = await assignChannelUseCase.execute('decl-1', { channel: 'VERDE', notes: 'Control SUNAT' }, 'comp-1');

    expect(res.channel).toBe('VERDE');
    expect(res.levante_granted).toBe(true);
    expect(shipmentRepo.updateShipmentStatus).toHaveBeenCalledWith('ship-1', 'comp-1', ShipmentStatus.CON_LEVANTE);
  });

  it('CP-IMP-09-02 | Escenario de error: bloquea cambio de canal o levante si ya tiene CON_LEVANTE o falta pago CDA', async () => {
    customsRepo.findDeclarationById.mockResolvedValueOnce(makeDeclaration('VERDE'));
    shipmentRepo.findShipmentById.mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.CON_LEVANTE });
    await expect(assignChannelUseCase.execute('decl-1', { channel: 'ROJO' }, 'comp-1')).rejects.toThrow(
      BadRequestException,
    );

    customsRepo.findDeclarationById.mockResolvedValueOnce(makeDeclaration('NARANJA'));
    shipmentRepo.findShipmentById.mockResolvedValueOnce({ id: 'ship-1', status: ShipmentStatus.EN_DESPACHO });
    settlementRepo.findSettlementsByDeclarationId.mockResolvedValueOnce([
      { id: 'set-1', status: SettlementStatus.GENERADA, amount_pen: 568.93 },
    ]);
    await expect(grantReleaseUseCase.execute('decl-1', {}, 'comp-1')).rejects.toThrow(BadRequestException);
  });
});
