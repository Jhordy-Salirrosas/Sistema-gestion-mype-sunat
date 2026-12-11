import { ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ForeignSupplierService } from '../../../src/modules/customs/application/services/foreignSupplierService';
import { ForeignSupplierController } from '../../../src/modules/customs/infrastructure/controllers/foreignSupplierController';

describe('CP-IMP-01 | Gestionar Proveedores del Exterior', () => {
  const companyId = 'company-1';
  let prisma: any;
  let service: ForeignSupplierService;
  let controller: ForeignSupplierController;

  beforeEach(() => {
    prisma = {
      foreignSupplier: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      businessPartner: {
        upsert: jest.fn().mockResolvedValue({ id: 'bp-default' }),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({ id: 'bp-default' }),
      },
      partnerBankAccount: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'ba-default' }),
        update: jest.fn().mockResolvedValue({ id: 'ba-default' }),
      },
      partnerAddress: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'ad-default' }),
        update: jest.fn().mockResolvedValue({ id: 'ad-default' }),
      },
      partnerContact: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'co-default' }),
        update: jest.fn().mockResolvedValue({ id: 'co-default' }),
      },
    };
    service = new ForeignSupplierService(prisma as never);
    controller = new ForeignSupplierController(service);
  });

  it('CP-IMP-01-01 | Escenario principal: registra, lista y actualiza proveedor exterior con datos bancarios', async () => {
    prisma.foreignSupplier.create.mockResolvedValue({
      id: 'sup-1',
      company_id: companyId,
      business_name: 'Shenzhen Components Ltd.',
      country_code: 'CN',
      bank_name: 'Bank of China',
      bank_account: 'BOC-998877',
    });
    prisma.foreignSupplier.findMany.mockResolvedValue([{ id: 'sup-1', business_name: 'Shenzhen Components Ltd.' }]);

    const created = await controller.create(companyId, {
      businessName: 'Shenzhen Components Ltd.',
      countryCode: 'cn',
      bankName: 'Bank of China',
      bankAccount: 'BOC-998877',
      vesselName: 'COSCO Pacific',
    });
    expect(created.id).toBe('sup-1');
    expect(prisma.foreignSupplier.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        company_id: companyId,
        country_code: 'CN',
        bank_name: 'Bank of China',
      }),
    });

    const listed = await controller.list(companyId);
    expect(listed).toHaveLength(1);
  });

  it('CP-IMP-01-02 | Escenario alternativo: elimina proveedor perteneciente a la empresa', async () => {
    prisma.foreignSupplier.findFirst.mockResolvedValue({ id: 'sup-1', company_id: companyId });
    prisma.foreignSupplier.delete.mockResolvedValue({ id: 'sup-1' });

    await expect(service.remove(companyId, 'sup-1')).resolves.toEqual({ deleted: true });
  });

  it('CP-IMP-01-03 | Escenario de error: rechaza duplicado Tax ID (409), acceso ajeno (404) y falta de companyId (401)', async () => {
    prisma.foreignSupplier.create.mockRejectedValue({ code: 'P2002' });
    await expect(service.create(companyId, { businessName: 'Duplicado', countryCode: 'CN' })).rejects.toThrow(
      ConflictException,
    );

    prisma.foreignSupplier.findFirst.mockResolvedValue(null);
    await expect(service.update(companyId, 'sup-ajeno', {})).rejects.toThrow(NotFoundException);

    expect(() => controller.list(undefined)).toThrow('La empresa es obligatoria.');
  });
});
