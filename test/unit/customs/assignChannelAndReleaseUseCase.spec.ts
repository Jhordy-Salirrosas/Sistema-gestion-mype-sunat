import { BadRequestException, NotFoundException } from '@nestjs/common';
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

describe('Sección 4 — Canal SUNAT y Autorización de Levante', () => {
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

    assignChannelUseCase = new AssignDeclarationChannelUseCase(
      customsRepo,
      shipmentRepo,
      settlementRepo,
    );
    grantReleaseUseCase = new GrantDeclarationReleaseUseCase(
      customsRepo,
      shipmentRepo,
      settlementRepo,
    );
  });

  it('asigna Canal SUNAT, sincroniza Etapa 8 y otorga Levante automático si VERDE y CDA pagado', async () => {
    customsRepo.findDeclarationById.mockResolvedValue(makeDeclaration('PENDIENTE'));
    shipmentRepo.findShipmentById.mockResolvedValue({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.EN_DESPACHO,
    });
    settlementRepo.findSettlementsByDeclarationId.mockResolvedValue([
      { id: 'set-1', status: SettlementStatus.PAGADA, amount_pen: 568.93 },
    ]);

    const res = await assignChannelUseCase.execute(
      'decl-1',
      { channel: 'VERDE', notes: 'Control selectivo SUNAT' },
      'comp-1',
    );

    expect(res.channel).toBe('VERDE');
    expect(res.levante_granted).toBe(true);
    expect(customsRepo.updateDeclarationChannel).toHaveBeenCalledWith('decl-1', 'comp-1', 'VERDE');
    expect(shipmentRepo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      expect.objectContaining({ stageIndex: 8, documentType: 'ASIGNACION_CANAL' }),
    );
    expect(shipmentRepo.updateShipmentStatus).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      ShipmentStatus.CON_LEVANTE,
    );
    expect(shipmentRepo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      expect.objectContaining({ stageIndex: 10, documentType: 'LEVANTE_AUTORIZADO' }),
    );
  });

  it('impide modificar Canal SUNAT si el expediente ya tiene CON_LEVANTE', async () => {
    customsRepo.findDeclarationById.mockResolvedValue(makeDeclaration('VERDE'));
    shipmentRepo.findShipmentById.mockResolvedValue({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.CON_LEVANTE,
    });

    await expect(
      assignChannelUseCase.execute('decl-1', { channel: 'ROJO' }, 'comp-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('bloquea Levante si el canal es PENDIENTE o existen liquidaciones CDA impagas', async () => {
    customsRepo.findDeclarationById.mockResolvedValueOnce(null);
    await expect(grantReleaseUseCase.execute('missing', 'comp-1')).rejects.toThrow(
      NotFoundException,
    );

    customsRepo.findDeclarationById.mockResolvedValueOnce(makeDeclaration('PENDIENTE'));
    await expect(grantReleaseUseCase.execute('decl-1', 'comp-1')).rejects.toThrow(
      /Canal de Control SUNAT/i,
    );

    customsRepo.findDeclarationById.mockResolvedValueOnce(makeDeclaration('NARANJA'));
    settlementRepo.findSettlementsByDeclarationId.mockResolvedValueOnce([
      { id: 'set-1', status: SettlementStatus.GENERADA, amount_pen: 462.75 },
    ]);
    await expect(grantReleaseUseCase.execute('decl-1', 'comp-1')).rejects.toThrow(
      /CDA pendientes por/i,
    );
  });

  it('autoriza Levante para Canal NARANJA/ROJO con CDA pagado y sincroniza Etapa 10', async () => {
    customsRepo.findDeclarationById.mockResolvedValue(makeDeclaration('NARANJA'));
    settlementRepo.findSettlementsByDeclarationId.mockResolvedValue([
      { id: 'set-1', status: SettlementStatus.PAGADA, amount_pen: 462.75 },
    ]);
    shipmentRepo.findShipmentById.mockResolvedValue({
      id: 'ship-1',
      shipment_number: 'EXP-2026-0004',
      status: ShipmentStatus.EN_DESPACHO,
    });

    const res = await grantReleaseUseCase.execute('decl-1', 'comp-1', 'GED aprobada');

    expect(res.levante_granted).toBe(true);
    expect(res.shipment_status).toBe(ShipmentStatus.CON_LEVANTE);
    expect(shipmentRepo.updateShipmentStatus).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      ShipmentStatus.CON_LEVANTE,
    );
    expect(shipmentRepo.syncLinkedOrderFromShipment).toHaveBeenCalledWith(
      'ship-1',
      'comp-1',
      expect.objectContaining({ stageIndex: 10, documentType: 'LEVANTE_AUTORIZADO' }),
    );
  });
});
