import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePurchaseDto } from '../../../src/modules/purchases/application/dto/createPurchaseDto';
import { PurchasesService } from '../../../src/modules/purchases/application/services/purchasesService';

/** Compra mínima válida: cada test sólo cambia el RUC del proveedor. */
const compraBase = (supplierDocNumber: string) => ({
  supplierDocNumber,
  supplierName: 'Distribuidora Lima S.A.C.',
  documentTypeCode: '01',
  documentSerial: 'F001',
  documentNumber: '0001234',
  issueDate: '2026-11-10',
  items: [{ sku: 'CEM-001', quantity: 1, unitCost: 100 }],
});

const erroresRuc = async (supplierDocNumber: string): Promise<string[]> => {
  const instancia = plainToInstance(CreatePurchaseDto, compraBase(supplierDocNumber));
  const resultado = await validate(instancia, { whitelist: true, forbidNonWhitelisted: true });
  return resultado
    .flatMap((error) => Object.values(error.constraints ?? {}))
    .filter((mensaje) => mensaje.includes('RUC'));
};

describe('CreatePurchaseDto · RUC del proveedor (Operación 02)', () => {
  it.each(['20100070970', '20601012341', '20553510661', '10123456781'])(
    'acepta el RUC válido %s',
    async (ruc) => {
      await expect(erroresRuc(ruc)).resolves.toEqual([]);
    },
  );

  it.each([
    ['asasasassa', 'letras'],
    ['2010007097O', 'letra O en lugar de cero'],
    ['20-100-070-970', 'guiones'],
  ])('rechaza el RUC con %s (%s)', async (ruc) => {
    const errores = await erroresRuc(ruc);
    expect(errores.join(' ')).toContain('RUC del proveedor');
  });

  it('rechaza un RUC con dígito verificador incorrecto', async () => {
    await expect(erroresRuc('20100070971')).resolves.not.toEqual([]);
    await expect(erroresRuc('20601012342')).resolves.not.toEqual([]);
  });

  it('rechaza prefijos que SUNAT no asigna', async () => {
    await expect(erroresRuc('30100070970')).resolves.not.toEqual([]);
  });

  it('rechaza longitudes distintas de 11', async () => {
    await expect(erroresRuc('2010007097')).resolves.not.toEqual([]);
    await expect(erroresRuc('201000709701')).resolves.not.toEqual([]);
  });
});

describe('PurchasesService.createPurchase · guarda de RUC', () => {
  const construir = () => {
    const prisma = {
      accountingRule: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(),
    };
    const service = new PurchasesService(prisma as never, { execute: jest.fn() } as never);
    return { service, prisma };
  };

  it.each(['asasasassa', '20100070971', '30100070970', ''])(
    'rechaza la compra con RUC "%s" sin tocar la base de datos',
    async (ruc) => {
      const { service, prisma } = construir();

      await expect(
        service.createPurchase('c1', compraBase(ruc) as never),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.accountingRule.findMany).not.toHaveBeenCalled();
    },
  );

  it('acepta el RUC válido y continúa con el flujo normal', async () => {
    const { service } = construir();

    await expect(
      service.createPurchase('c1', compraBase('20100070970') as never),
    ).rejects.toThrow('líneas 1 a 3');
  });
});
