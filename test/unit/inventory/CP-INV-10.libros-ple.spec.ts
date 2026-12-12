import { BadRequestException } from '@nestjs/common';
import { EvaluateBookObligationUseCase } from '../../../src/modules/inventory/application/use-cases/evaluateBookObligationUseCase';
import { GeneratePleBookUseCase } from '../../../src/modules/inventory/application/use-cases/generatePleBookUseCase';

describe('CP-INV-10 | Gestionar Libros Electrónicos PLE (12.1 / 13.1) y Art. 35 LIR', () => {
  it('CP-INV-10-01 | Escenario principal: evalúa obligación Art. 35 LIR según UIT y genera PLE 12.1 y 13.1', async () => {
    const evalUseCase = new EvaluateBookObligationUseCase({ saveDecision: jest.fn(async (d) => d) } as any);
    const below500 = await evalUseCase.execute({ fiscal_year: 2026, annual_revenue_uit: 450, tax_regime: 'MYPE_TRIBUTARIO' }, 'c1');
    expect(below500.ple12_1Status).toBe('EXCEPTUADO');
    expect(below500.ple13_1Status).toBe('EXCEPTUADO');

    const movementRepoMock: any = {
      findAllByCompany: jest.fn().mockResolvedValue([
        {
          id: 'mov-1',
          sku: 'LAP-001',
          movementDate: new Date('2026-05-15'),
          documentTypeCode: '50',
          documentSerial: '118',
          documentNumber: '048291',
          operationTypeCode: '18',
          productDescription: 'Laptop Core i7',
          direction: 'ENTRADA',
          quantity: 10,
          unitCost: 2000,
          totalCost: 20000,
          resultingStock: 10,
          resultingUnitCost: 2000,
          resultingTotalValue: 20000,
        },
      ]),
    };
    const ple13 = { generate: jest.fn().mockReturnValue({ fileName: 'LE2060101234120260500130100001111.txt', content: '13.1', recordsCount: 1 }) };
    const ple12 = { generate: jest.fn().mockReturnValue({ fileName: 'LE2060101234120260500120100001111.txt', content: '12.1', recordsCount: 1 }) };
    const pleUseCase = new GeneratePleBookUseCase(movementRepoMock, ple13 as any, ple12 as any);

    const res13 = await pleUseCase.execute({ book_type: '13.1', fiscal_year: 2026, month: '05' }, 'c1', '20601012341');
    const res12 = await pleUseCase.execute({ book_type: '12.1', fiscal_year: 2026, month: '05' }, 'c1', '20601012341');
    expect(res13.recordsCount).toBe(1);
    expect(res12.recordsCount).toBe(1);
  });

  it('CP-INV-10-02 | Escenario de error: rechaza exportación PLE sin companyId o sin RUC de empresa', async () => {
    const pleUseCase = new GeneratePleBookUseCase({ findAllByCompany: jest.fn().mockResolvedValue([]) } as any, {} as any, {} as any);
    await expect(
      pleUseCase.execute({ book_type: '13.1', fiscal_year: 2026 }, '', '20601012341'),
    ).rejects.toThrow(BadRequestException);
    await expect(
      pleUseCase.execute({ book_type: '13.1', fiscal_year: 2026 }, 'c1', ''),
    ).rejects.toThrow(BadRequestException);
  });
});
