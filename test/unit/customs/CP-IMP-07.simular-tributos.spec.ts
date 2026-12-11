import { CalculateCifRule } from '../../../src/modules/customs/domain/rules/calculateCifRule';
import { CalculateCustomsTaxesRule } from '../../../src/modules/customs/domain/rules/calculateCustomsTaxesRule';
import { SimulateDamTaxesUseCase } from '../../../src/modules/customs/application/use-cases/simulateDamTaxesUseCase';

describe('CP-IMP-07 | Simular y Calcular Tributos Aduaneros (DUA / DAM)', () => {
  const simulateUseCase = new SimulateDamTaxesUseCase();

  it('CP-IMP-07-01 | Escenario principal: calcula CIF y liquida tributos SUNAT (AdValorem, IGV, IPM, Percepción) sin persistir', async () => {
    const cif = CalculateCifRule.execute({
      fobUsd: 10000,
      freightUsd: 1000,
      insuranceUsd: 100,
      exchangeRate: 3.8,
    });
    expect(cif.cifUsd).toBe(11100);
    expect(cif.cifPen).toBe(42180);

    const simulation = await simulateUseCase.execute({
      fobValueUsd: 10000,
      freightValueUsd: 1000,
      insuranceValueUsd: 100,
      exchangeRate: 3.8,
      adValoremRate: 0,
      perceptionRate: 3.5,
      items: [
        {
          hsCode: '8471.30.00.00',
          commercialDescription: 'Laptops de libre comercio',
          quantity: 20,
          fobUnitUsd: 500,
        },
      ],
    });
    expect(simulation.liquidation.cifUsd).toBe(11100);
    expect(simulation.hasRestrictedGoods).toBe(false);
  });

  it('CP-IMP-07-02 | Escenario alternativo: detecta mercancía restringida (MTC) y calcula tributos con tasa AdValorem', async () => {
    const taxes = CalculateCustomsTaxesRule.execute({
      cifPen: 20900,
      adValoremRate: 6,
      perceptionRate: 3.5,
    } as any);
    expect(taxes.adValoremAmountPen).toBeGreaterThan(0);

    const restricted = await simulateUseCase.execute({
      fobValueUsd: 5000,
      freightValueUsd: 500,
      insuranceValueUsd: 50,
      exchangeRate: 3.8,
      adValoremRate: 6,
      items: [
        {
          hsCode: '8517.13.00.00',
          commercialDescription: 'Smartphones con radiofrecuencia',
          quantity: 10,
          fobUnitUsd: 500,
        },
      ],
    });
    expect(restricted.hasRestrictedGoods).toBe(true);
    expect(restricted.vuceWarnings[0].controllingEntity).toBe('MTC');
  });

  it('CP-IMP-07-03 | Escenario de error: rechaza valores FOB menores o iguales a cero', () => {
    expect(() =>
      CalculateCifRule.execute({
        fobUsd: 0,
        freightUsd: 100,
        insuranceUsd: 10,
        exchangeRate: 3.8,
      }),
    ).toThrow('FOB debe ser estrictamente mayor a 0');
  });
});
