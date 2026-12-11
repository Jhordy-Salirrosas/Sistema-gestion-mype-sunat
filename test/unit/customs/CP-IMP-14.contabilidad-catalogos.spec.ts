import { UnauthorizedException } from '@nestjs/common';
import { CustomsAccountingService } from '../../../src/modules/customs/application/services/customsAccountingService';
import { MasterDataController } from '../../../src/modules/customs/infrastructure/controllers/masterDataController';

describe('CP-IMP-14 | Sincronizar Contabilidad y Catálogos de Importación', () => {
  it('CP-IMP-14-01 | Escenario principal: obtiene reglas PCGE 2019 y cuadra los 6 asientos contables de importación', async () => {
    const mockPrisma: any = {
      accountingRule: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn().mockResolvedValue({}) },
      customsShipment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ship-1',
          shipment_number: 'EXP-2026-0001',
          supplier: { business_name: 'SHENZHEN TECH CO.' },
          declarations: [
            {
              dua_number: '118-2026-10-001234',
              exchange_rate: 3.75,
              fob_value_usd: 20000,
              freight_value_usd: 1000,
              insurance_value_usd: 500,
              cif_value_pen: 80625,
              ad_valorem_amount_pen: 4837.5,
              igv_ipm_amount_pen: 15383.25,
              perception_amount_pen: 3529.6,
              settlements: [{ cda_number: 'CDA-118261001234' }],
            },
          ],
          local_expenses: [{ net_amount_pen: 500, expense_concept: 'AGENCIA' }],
          landed_cost_sheet: { total_inventory_cost_pen: 85962.5 },
        }),
      },
      accountingEntry: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new CustomsAccountingService(mockPrisma, { execute: jest.fn() } as any);

    const rules = await service.getMappingRules('company-1');
    expect(rules.find((r) => r.roleCode === 'FOB_EXTERIOR')?.accountCode).toBe('6011');
    expect(rules.find((r) => r.roleCode === 'ALMACEN_FINAL')?.accountCode).toBe('20111');

    const summary = await service.getAccountingSummary('company-1', 'ship-1');
    expect(summary.entriesCount).toBe(6);
    expect(summary.isAuditBalanced).toBe(true);
  });

  it('CP-IMP-14-02 | Escenario alternativo: delega consulta de catálogos aduaneros (puertos, bancos autorizados, incoterms) con companyId', async () => {
    const mockMasterData: any = {
      listPorts: jest.fn().mockResolvedValue([{ code: 'PECLL', name: 'Callao' }]),
      listAuthorizedBanks: jest.fn().mockResolvedValue([{ code: '002', name: 'BCP' }]),
      listIncoterms: jest.fn().mockResolvedValue([{ code: 'FOB', name: 'Free On Board' }]),
    };
    const controller = new MasterDataController(mockMasterData);

    await expect(controller.listPorts('MARITIMO')).resolves.toHaveLength(1);
    await expect(controller.listAuthorizedBanks('company-1')).resolves.toHaveLength(1);
    await expect(controller.listIncoterms()).resolves.toHaveLength(1);
  });

  it('CP-IMP-14-03 | Escenario de error: bloquea endpoints protegidos de catálogos cuando falta companyId', async () => {
    const controller = new MasterDataController({} as any);
    expect(() => controller.listCustomsServices(undefined)).toThrow(UnauthorizedException);
  });
});
