import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ForeignSupplierService } from '../../../src/modules/customs/application/services/foreignSupplierService';

function createPrismaMock() {
  return {
    foreignSupplier: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'fs1-12345678' }),
      update: jest.fn().mockResolvedValue({ id: 'fs1-12345678' }),
      delete: jest.fn().mockResolvedValue({ id: 'fs1-12345678' }),
    },
    businessPartner: {
      upsert: jest.fn().mockResolvedValue({ id: 'bp1', roles: ['PROVEEDOR'], country_code: 'CN', currency_code: 'USD' }),
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'bp1' }),
    },
    partnerBankAccount: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'ba1' }),
      create: jest.fn().mockResolvedValue({ id: 'ba1' }),
    },
    partnerAddress: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'pa1' }),
      create: jest.fn().mockResolvedValue({ id: 'pa1' }),
    },
    partnerContact: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'pc1' }),
      create: jest.fn().mockResolvedValue({ id: 'pc1' }),
    },
  };
}

describe('ForeignSupplierService (ramas completas)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('lista proveedores con y sin filtro de búsqueda', async () => {
    const prisma = createPrismaMock();
    const svc = new ForeignSupplierService(prisma as never);
    await svc.list('c1');
    await svc.list('c1', 'shenzhen');
    expect(prisma.foreignSupplier.findMany).toHaveBeenCalledTimes(2);
  });

  it('valida obligatorios, P2002, errores genéricos y sincronización en create', async () => {
    const prisma = createPrismaMock();
    const svc = new ForeignSupplierService(prisma as never);

    await expect(svc.create('c1', { businessName: '', countryCode: 'CN' } as never)).rejects.toThrow(BadRequestException);

    // P2002 y otro error
    prisma.foreignSupplier.create.mockRejectedValueOnce({ code: 'P2002' });
    await expect(svc.create('c1', { businessName: 'Acme', countryCode: 'CN' } as never)).rejects.toThrow(ConflictException);
    prisma.foreignSupplier.create.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.create('c1', { businessName: 'Acme', countryCode: 'CN' } as never)).rejects.toThrow('db down');

    // Creación creando subregistros (sin existentes)
    await svc.create('c1', {
      businessName: 'Shenzhen Co',
      countryCode: 'cn',
      taxId: 'CN-001',
      defaultCurrency: 'usd',
      isRelated: true,
      address: 'Road 1',
      city: 'Shenzhen',
      postalCode: '518000',
      email: 'a@b.com',
      phone: '123',
      contactName: 'Li',
      paymentTerms: 'TT',
      bankName: 'BOC',
      bankAccount: '0001',
      swiftCode: 'BKCH',
      vesselName: 'MSC',
      voyageNumber: 'V1',
      blNumber: 'BL1',
      portOrigin: 'CNSHA',
    });

    // Creación actualizando subregistros existentes
    prisma.partnerBankAccount.findFirst.mockResolvedValueOnce({ id: 'ba1', bank_name: 'Old', account_number: '1', swift: 'S' });
    prisma.partnerAddress.findFirst.mockResolvedValueOnce({ id: 'pa1', address: 'Old', city: 'Old', postal_code: '0' });
    prisma.partnerContact.findFirst.mockResolvedValueOnce({ id: 'pc1', email: 'o@e.com', phone: '0' });
    await svc.create('c1', {
      businessName: 'Shenzhen Co',
      countryCode: 'CN',
      bankName: 'BOC',
      bankAccount: '0001',
      city: 'Shenzhen',
      contactName: 'Li',
    });

    // Creación cuando falla la sincronización con BusinessPartner (no debe bloquear)
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    prisma.businessPartner.upsert.mockRejectedValueOnce(new Error('sync fail'));
    const res = await svc.create('c1', { businessName: 'Fallback Co', countryCode: 'US' });
    expect(res.id).toBe('fs1-12345678');
  });

  it('cubre update (creando, actualizando y fallando sync) y remove', async () => {
    const prisma = createPrismaMock();
    const svc = new ForeignSupplierService(prisma as never);

    prisma.foreignSupplier.findFirst.mockResolvedValueOnce(null);
    await expect(svc.update('c1', 'missing', {} as never)).rejects.toThrow(NotFoundException);

    // update creando subregistros en partner
    prisma.foreignSupplier.findFirst.mockResolvedValueOnce({ id: 'fs1-12345678', tax_id: 'CN-001' });
    prisma.businessPartner.findFirst.mockResolvedValueOnce({ id: 'bp1', roles: ['PROVEEDOR'], country_code: 'CN', currency_code: 'USD' });
    await svc.update('c1', 'fs1-12345678', {
      taxId: 'CN-001',
      businessName: 'Updated Co',
      countryCode: 'us',
      defaultCurrency: 'eur',
      isRelated: false,
      address: 'New Rd',
      city: 'Miami',
      postalCode: '33101',
      email: 'u@e.com',
      phone: '999',
      contactName: 'John',
      paymentTerms: 'NET 30',
      bankName: 'Chase',
      bankAccount: '888',
      swiftCode: 'CHAS',
      vesselName: 'V2',
      voyageNumber: 'VY2',
      blNumber: 'BL2',
      portOrigin: 'USMIA',
    });

    // update actualizando subregistros existentes en partner
    prisma.foreignSupplier.findFirst.mockResolvedValueOnce({ id: 'fs1-12345678', tax_id: null });
    prisma.businessPartner.findFirst.mockResolvedValueOnce({ id: 'bp1', roles: [], country_code: 'CN', currency_code: 'USD' });
    prisma.partnerBankAccount.findFirst.mockResolvedValueOnce({ id: 'ba1' });
    prisma.partnerAddress.findFirst.mockResolvedValueOnce({ id: 'pa1', address: 'Old' });
    prisma.partnerContact.findFirst.mockResolvedValueOnce({ id: 'pc1' });
    await svc.update('c1', 'fs1-12345678', {
      bankName: 'Citi',
      bankAccount: '777',
      city: 'NY',
      contactName: 'Jane',
    });

    // update cuando falla sync
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    prisma.foreignSupplier.findFirst.mockResolvedValueOnce({ id: 'fs1-12345678', tax_id: 'CN-001' });
    prisma.businessPartner.findFirst.mockRejectedValueOnce(new Error('sync err'));
    await svc.update('c1', 'fs1-12345678', { businessName: 'Safe' });

    // remove
    prisma.foreignSupplier.findFirst.mockResolvedValueOnce({ id: 'fs1-12345678' });
    await expect(svc.remove('c1', 'fs1-12345678')).resolves.toEqual({ deleted: true });
  });
});
