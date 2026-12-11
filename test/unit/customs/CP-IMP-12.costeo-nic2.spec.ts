import { NotFoundException } from '@nestjs/common';
import { ProrationEngine } from '../../../src/modules/customs/domain/rules/ProrationEngine';
import { ApproveLandedCostSheetUseCase } from '../../../src/modules/customs/application/use-cases/approveLandedCostSheetUseCase';

describe('CP-IMP-12 | Costear Importación (Landed Cost NIC 2)', () => {
  it('CP-IMP-12-01 | Escenario principal: prorratea gastos locales NIC 2 por peso/FOB y calcula costo unitario real', () => {
    const items = [
      {
        itemId: 'item-laptop-01',
        itemCode: 'LAP-GAMER-001',
        description: 'Laptop Gamer 16GB',
        quantity: 100,
        netWeightKg: 250,
        fobUsd: 50000,
        cifPen: 204375,
        adValoremPen: 0,
      },
    ];
    const expenses = [
      { concept: 'ALMACENAJE_PORTUARIO', netAmountPen: 2800, prorationMethod: 'PESO_BRUTO' as const },
      { concept: 'VISTO_BUENO_NAVIERA', netAmountPen: 1200, prorationMethod: 'VALOR_FOB' as const },
      { concept: 'TRANSPORTE_LOCAL_CALLAO', netAmountPen: 1500, prorationMethod: 'PESO_BRUTO' as const },
      { concept: 'AGENCIA_DE_ADUANA', netAmountPen: 2200, prorationMethod: 'VALOR_FOB' as const },
    ];

    const result = ProrationEngine.calculateLandedCost(items, expenses);

    expect(result.totalLocalExpensesPen).toBe(7700);
    expect(result.totalInventoryCostPen).toBe(212075);
    expect(result.items[0].unitLandedCostPen).toBe(2120.75);
  });

  it('CP-IMP-12-02 | Escenario alternativo: aprueba hoja de costeo discriminando mercadería vs activo fijo y emite evento', async () => {
    const mockLandedCostRepo = {
      findLandedCostSheetByShipmentId: jest.fn().mockResolvedValue({
        id: 'sheet-01',
        version: 1,
        total_cif_pen: 200000,
        total_duties_pen: 0,
        total_local_expenses_pen: 4000,
        total_inventory_cost_pen: 204000,
        approved_by_accountant: false,
        status: 'BORRADOR',
        shipment: {
          declarations: [
            {
              id: 'decl-01',
              items: [
                {
                  product_code: 'LAP-01',
                  commercial_description: 'Laptop Venta',
                  quantity: 100,
                  final_landed_cost_unit_pen: 2000,
                  destination_type: 'MERCADERIA',
                },
                {
                  product_code: 'SERV-01',
                  commercial_description: 'Servidor Interno',
                  quantity: 1,
                  final_landed_cost_unit_pen: 4000,
                  destination_type: 'ACTIVO_FIJO',
                },
              ],
            },
          ],
        },
      }),
      saveLandedCostSheet: jest.fn().mockImplementation(async (data) => data),
    };
    const mockEventPublisher = { publishCostApproved: jest.fn().mockResolvedValue(undefined) };

    const useCase = new ApproveLandedCostSheetUseCase(mockLandedCostRepo as any, mockEventPublisher as any);
    const res = await useCase.execute({ shipmentId: 'ship-01' }, 'comp-1');

    expect(res.commercialItemsCount).toBe(1);
    expect(res.fixedAssetItemsCount).toBe(1);
    expect(mockEventPublisher.publishCostApproved).toHaveBeenCalledTimes(1);
  });

  it('CP-IMP-12-03 | Escenario de error: rechaza aprobación si no existe hoja de costos para el expediente', async () => {
    const mockLandedCostRepo = { findLandedCostSheetByShipmentId: jest.fn().mockResolvedValue(null) };
    const useCase = new ApproveLandedCostSheetUseCase(mockLandedCostRepo as any, { publishCostApproved: jest.fn() } as any);

    await expect(useCase.execute({ shipmentId: 'ship-none' }, 'comp-1')).rejects.toThrow(NotFoundException);
  });
});
