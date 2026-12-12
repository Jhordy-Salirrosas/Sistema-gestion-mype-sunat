import { BadRequestException } from '@nestjs/common';
import { RegisterDuaWizardUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaWizardUseCase';
import { CustomsDeclarationEntity } from '../../../src/modules/customs/domain/entities/customsDeclarationEntity';
import { DuaNumberVO } from '../../../src/modules/customs/domain/value-objects/duaNumberVo';
import { HsCodeVO } from '../../../src/modules/customs/domain/value-objects/hsCodeVo';
import type { ICustomsRepositoryPort } from '../../../src/modules/customs/domain/ports/customsRepositoryPort';
import type { ICustomsShipmentRepositoryPort } from '../../../src/modules/customs/domain/ports/customsShipmentRepositoryPort';
import type { ICustomsSettlementRepositoryPort } from '../../../src/modules/customs/domain/ports/customsSettlementRepositoryPort';

describe('CP-IMP-08 | Registrar y Numerar Declaración Aduanera (DAM)', () => {
  let useCase: RegisterDuaWizardUseCase;
  let mockCustomsRepo: jest.Mocked<ICustomsRepositoryPort>;
  let mockShipmentRepo: jest.Mocked<ICustomsShipmentRepositoryPort>;
  let mockSettlementRepo: jest.Mocked<ICustomsSettlementRepositoryPort>;

  beforeEach(() => {
    mockCustomsRepo = {
      saveDeclarationWithItemsAndKardex: jest.fn(),
      findDeclarationById: jest.fn(),
      findDeclarationsByCompany: jest.fn(),
      findKardexMovementsByCompany: jest.fn(),
      findLatestKardexMovementByItem: jest.fn(),
      registerKardexMovements: jest.fn(),
    };
    mockShipmentRepo = {
      createShipment: jest.fn(),
      updateShipmentStatus: jest.fn().mockResolvedValue({ id: 'ship-123' }),
      findShipmentById: jest.fn(),
      findShipmentByNumber: jest.fn(),
      listShipments: jest.fn(),
      addDocument: jest.fn(),
      addEvent: jest.fn().mockResolvedValue({ id: 'evt-1' }),
      getShipmentEvents: jest.fn(),
      getShipmentDocuments: jest.fn(),
    };
    mockSettlementRepo = {
      createSettlements: jest.fn(),
      findSettlementById: jest.fn(),
      findSettlementsByDeclarationId: jest.fn(),
      findPendingSettlementsByCompany: jest.fn(),
      registerSettlementPayment: jest.fn(),
    };
    useCase = new RegisterDuaWizardUseCase(mockCustomsRepo, mockShipmentRepo, mockSettlementRepo);
  });

  it('CP-IMP-08-01 | Escenario principal: numera DAM vía Wizard generando liquidaciones CDA y evento NUMERACION', async () => {
    mockShipmentRepo.findShipmentById.mockResolvedValue({ id: 'ship-123', shipment_number: 'EXP-2026-0001' });
    mockCustomsRepo.saveDeclarationWithItemsAndKardex.mockImplementation(
      async (decl) => new CustomsDeclarationEntity({ ...decl.toPrimitives(), id: 'decl-123' }),
    );
    mockSettlementRepo.createSettlements.mockResolvedValue([
      { id: 'sett-1', settlement_type: 'TIPO_0010_DECLARACION', cda_number: '11820260010001' },
      { id: 'sett-2', settlement_type: 'TIPO_0026_MAYOR_VALOR', cda_number: '11820260026001' },
    ]);

    const result = await useCase.execute(
      {
        shipment_id: 'ship-123',
        dua_number: '118-2026-10-001234',
        customs_agency_code: '118',
        regime_code: '10',
        dispatch_mode: '10',
        numeration_date: '2026-03-15T00:00:00.000Z',
        fob_value_usd: 50000,
        freight_value_usd: 3000,
        insurance_value_usd: 0,
        exchange_rate: 3.75,
        ad_valorem_rate: 0,
        perception_rate: 3.5,
        channel: 'VERDE',
        items: [
          {
            item_order: 1,
            hs_code: '8471300000',
            commercial_description: 'LAPTOP LENOVO THINKPAD',
            quantity: 100,
            unit_code: 'NIU',
            fob_unit_usd: 500,
          },
        ],
      },
      'comp-1',
    );

    expect(result.declaration).toBeDefined();
    expect(result.taxBreakdown.isInsuranceTppsApplied).toBe(true);
    expect(result.settlements).toHaveLength(2);
    expect(mockShipmentRepo.addEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'NUMERACION' }));
  });

  it('CP-IMP-08-02 | Escenario de validación: Value Objects aceptan formato oficial DUA y Subpartida Nacional (10 dígitos)', () => {
    const dua = new DuaNumberVO('118-2026-10-001234');
    const hs = new HsCodeVO('8471.30.00.00');
    expect(dua.getValue()).toBe('118-2026-10-001234');
    expect(hs.getValue()).toBe('8471300000');
  });

  it('CP-IMP-08-03 | Escenario de error: rechaza DUA con formato inválido o expediente inexistente en Wizard', async () => {
    expect(() => new DuaNumberVO('INVALIDA')).toThrow();
    expect(() => new HsCodeVO('123')).toThrow();

    mockShipmentRepo.findShipmentById.mockResolvedValue(null);
    await expect(
      useCase.execute(
        {
          shipment_id: 'no-existe',
          dua_number: '118-2026-10-001234',
          customs_agency_code: '118',
          regime_code: '10',
          dispatch_mode: '10',
          numeration_date: '2026-03-15T00:00:00.000Z',
          fob_value_usd: 1000,
          freight_value_usd: 100,
          insurance_value_usd: 10,
          exchange_rate: 3.75,
          ad_valorem_rate: 0,
          perception_rate: 3.5,
          items: [],
        },
        'comp-1',
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
