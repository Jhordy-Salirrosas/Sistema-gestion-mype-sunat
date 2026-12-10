import { BadRequestException } from '@nestjs/common';
import { GeneratePleBookUseCase } from '../../../src/modules/inventory/application/use-cases/generatePleBookUseCase';

describe('GeneratePleBookUseCase', () => {
  let useCase: GeneratePleBookUseCase;
  let movementRepoMock: any;
  let ple13AdapterMock: any;
  let ple12AdapterMock: any;

  beforeEach(() => {
    movementRepoMock = {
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
        {
          id: 'mov-2',
          sku: 'LAP-001',
          movementDate: new Date('2026-06-01'),
          documentTypeCode: undefined,
          documentSerial: undefined,
          documentNumber: undefined,
          operationTypeCode: '01',
          productDescription: 'Laptop Core i7',
          direction: 'SALIDA',
          quantity: 2,
          unitCost: 2000,
          totalCost: 4000,
          resultingStock: 8,
          resultingUnitCost: 2000,
          resultingTotalValue: 16000,
        },
      ]),
    };

    ple13AdapterMock = {
      generate: jest.fn().mockReturnValue({
        fileName: 'LE20601012341202600130100001111.txt',
        content: 'PLE 13.1 CONTENT',
        recordsCount: 2,
      }),
    };

    ple12AdapterMock = {
      generate: jest.fn().mockReturnValue({
        fileName: 'LE20601012341202600120100001111.txt',
        content: 'PLE 12.1 CONTENT',
        recordsCount: 2,
      }),
    };

    useCase = new GeneratePleBookUseCase(
      movementRepoMock,
      ple13AdapterMock,
      ple12AdapterMock,
    );
  });

  it('arroja BadRequestException si no se especifica companyId o companyRuc', async () => {
    await expect(
      useCase.execute({ book_type: '13.1', fiscal_year: 2026 }, '', '20601012341'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      useCase.execute({ book_type: '13.1', fiscal_year: 2026 }, 'comp-1', ''),
    ).rejects.toThrow(BadRequestException);
  });

  it('genera con éxito el libro PLE 13.1 (Inventario Permanente Valorizado)', async () => {
    const res = await useCase.execute(
      { book_type: '13.1', fiscal_year: 2026, month: '05' },
      'comp-1',
      '20601012341',
    );

    expect(movementRepoMock.findAllByCompany).toHaveBeenCalled();
    expect(ple13AdapterMock.generate).toHaveBeenCalledWith(
      '20601012341',
      2026,
      expect.arrayContaining([
        expect.objectContaining({
          periodYearMonth: '20260500',
          sku: 'LAP-001',
          documentTypeCode: '50',
          direction: 'ENTRADA',
        }),
        expect.objectContaining({
          documentTypeCode: '00',
          documentSerial: '-',
          documentNumber: '-',
          direction: 'SALIDA',
        }),
      ]),
      '05',
    );
    expect(res.fileName).toBe('LE20601012341202600130100001111.txt');
  });

  it('genera con éxito el libro PLE 12.1 (Registro de Unidades Físicas)', async () => {
    const res = await useCase.execute(
      { book_type: '12.1', fiscal_year: 2026 },
      'comp-1',
      '20601012341',
    );

    expect(movementRepoMock.findAllByCompany).toHaveBeenCalled();
    expect(ple12AdapterMock.generate).toHaveBeenCalledWith(
      '20601012341',
      2026,
      expect.arrayContaining([
        expect.objectContaining({
          periodYearMonth: '20260000',
          sku: 'LAP-001',
          direction: 'ENTRADA',
        }),
      ]),
      '00',
    );
    expect(res.fileName).toBe('LE20601012341202600120100001111.txt');
  });

  it('ordena cronológicamente ascendente, usa código FIFO (1) y atributos reales de almacén/producto', async () => {
    movementRepoMock.findAllByCompany.mockResolvedValueOnce([
      {
        id: 'mov-late',
        sku: 'PIN-01',
        movementDate: new Date('2026-06-20'),
        createdAt: new Date('2026-06-20T12:00:00Z'),
        operationTypeCode: '01',
        productDescription: 'Pintura Galón',
        sunatTypeCode: '01',
        sunatUnitCode: 'GLI',
        sunatEstablishmentCode: '0002',
        direction: 'SALIDA',
        quantity: 2,
        unitCost: 30,
        totalCost: 60,
        resultingStock: 8,
        resultingUnitCost: 30,
        resultingTotalValue: 240,
      },
      {
        id: 'mov-early',
        sku: 'PIN-01',
        movementDate: new Date('2026-06-05'),
        createdAt: new Date('2026-06-05T09:00:00Z'),
        operationTypeCode: '02',
        productDescription: 'Pintura Galón',
        sunatTypeCode: '01',
        sunatUnitCode: 'GLI',
        sunatEstablishmentCode: '0002',
        direction: 'ENTRADA',
        quantity: 10,
        unitCost: 30,
        totalCost: 300,
        resultingStock: 10,
        resultingUnitCost: 30,
        resultingTotalValue: 300,
      },
    ]);

    const prismaMock = {
      company: { findUnique: jest.fn().mockResolvedValue({ inventory_cost_method: 'FIFO' }) },
    };
    const fifoUseCase = new GeneratePleBookUseCase(
      movementRepoMock,
      ple13AdapterMock,
      ple12AdapterMock,
      prismaMock as never,
    );

    await fifoUseCase.execute(
      { book_type: '13.1', fiscal_year: 2026, month: '06' },
      'comp-1',
      '20601012341',
    );

    const passedInputs = ple13AdapterMock.generate.mock.calls[0][2];
    expect(passedInputs[0]).toMatchObject({
      operationTypeCode: '02',
      valuationMethodCode: '1',
      unitCode: 'GLI',
      establishmentCode: '0002',
    });
    expect(passedInputs[1]).toMatchObject({
      operationTypeCode: '01',
      valuationMethodCode: '1',
    });
    expect(ple13AdapterMock.generate).toHaveBeenCalledWith(
      '20601012341',
      2026,
      expect.any(Array),
      '06',
    );
  });

  it('rechaza mes inválido fuera de 00 o 01-12', async () => {
    await expect(
      useCase.execute({ book_type: '13.1', fiscal_year: 2026, month: '13' }, 'comp-1', '20601012341'),
    ).rejects.toThrow(BadRequestException);
  });
});
