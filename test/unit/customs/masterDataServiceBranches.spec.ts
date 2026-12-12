import { ConflictException, NotFoundException } from '@nestjs/common';
import { MasterDataService } from '../../../src/modules/customs/application/services/masterDataService';

function createPrismaMock() {
  return {
    currency: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: 'USD' }),
      delete: jest.fn().mockResolvedValue({ code: 'USD' }),
    },
    exchangeRate: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ id: 'er1' }),
      findUnique: jest.fn().mockResolvedValue({ id: 'er1' }),
      update: jest.fn().mockResolvedValue({ id: 'er1' }),
      findFirst: jest.fn().mockResolvedValue(null),
      delete: jest.fn().mockResolvedValue({ id: 'er1' }),
    },
    incoterm: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: 'FOB' }),
      delete: jest.fn().mockResolvedValue({ code: 'FOB' }),
    },
    businessPartner: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'p1', doc_number: '20100070970' }),
      update: jest.fn().mockResolvedValue({ id: 'p1' }),
      delete: jest.fn().mockResolvedValue({ id: 'p1' }),
    },
    partnerAddress: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'a1' }),
      update: jest.fn().mockResolvedValue({ id: 'a1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      delete: jest.fn().mockResolvedValue({ id: 'a1' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    partnerContact: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'c1' }),
      update: jest.fn().mockResolvedValue({ id: 'c1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      delete: jest.fn().mockResolvedValue({ id: 'c1' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    partnerBankAccount: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'b1' }),
      update: jest.fn().mockResolvedValue({ id: 'b1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      delete: jest.fn().mockResolvedValue({ id: 'b1' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    partnerTaxStatus: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn().mockResolvedValue({ id: 'ts1' }),
    },
    foreignSupplier: {
      upsert: jest.fn().mockResolvedValue({ id: 'fs1' }),
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'fs1' }),
    },
    documentType: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: 'FAC' }),
      delete: jest.fn().mockResolvedValue({ code: 'FAC' }),
    },
    accountingMapping: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ id: 'am1' }),
    },
    country: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: 'PE' }),
      delete: jest.fn().mockResolvedValue({ code: 'PE' }),
    },
    port: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: 'PECLL' }),
      delete: jest.fn().mockResolvedValue({ code: 'PECLL' }),
    },
    inventoryProduct: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'ip1' }),
      update: jest.fn().mockResolvedValue({ id: 'ip1' }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    customsOffice: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: '118' }),
      update: jest.fn().mockResolvedValue({ code: '118' }),
    },
    authorizedBank: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: '002' }),
      update: jest.fn().mockResolvedValue({ code: '002' }),
    },
    vuceEntity: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ code: 'SENASA' }),
      update: jest.fn().mockResolvedValue({ code: 'SENASA' }),
    },
    customsBroker: {
      count: jest.fn().mockResolvedValue(10),
      upsert: jest.fn().mockResolvedValue({ broker_code: '0014' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ broker_code: '0014' }),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(async (arg: any) => (typeof arg === 'function' ? arg(createPrismaMock()) : Promise.all(arg))),
  };
}

describe('MasterDataService (ramas completas)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('cubre monedas, incoterms, países, puertos, tipos de documento, mapeo contable, aduanas, bancos y VUCE', async () => {
    const prisma = createPrismaMock();
    const svc = new MasterDataService(prisma as never);

    await svc.listCurrencies();
    await svc.upsertCurrency({ code: 'usd', name: 'Dólar', symbol: '$' });
    await svc.upsertCurrency({ code: 'eur', name: 'Euro', symbol: '€', decimals: 4, isActive: false });
    await svc.deleteCurrency('usd');

    await svc.listIncoterms();
    await svc.upsertIncoterm({ code: 'fob', name: 'Free On Board' });
    await svc.upsertIncoterm({ code: 'cif', name: 'Cost Insurance Freight', version: '2010', namedPlaceRequired: false, isActive: false });
    await svc.deleteIncoterm('fob');

    await svc.listDocumentTypes();
    await svc.upsertDocumentType({ code: 'fac', name: 'Factura' });
    await svc.upsertDocumentType({ code: 'bl', name: 'BL', stage: 'EMBARQUE', isRequired: true, allowedFormats: ['pdf'], isActive: false });
    await svc.deleteDocumentType('fac');

    await svc.listAccountingMappings('c1');
    await svc.upsertAccountingMapping('c1', { processCode: 'imp', roleCode: 'fob', accountCode: '6011' });
    await svc.upsertAccountingMapping('c1', { processCode: 'imp', roleCode: 'igv', accountCode: '4011', isActive: false });

    await svc.listCountries();
    await svc.upsertCountry({ code: 'pe', name: 'Perú' });
    await svc.upsertCountry({ code: 'us', name: 'USA', status: 'inactivo' });
    await svc.deleteCountry('pe');

    await svc.listPorts();
    await svc.listPorts('ALL');
    await svc.listPorts('ORIGIN');
    await svc.listPorts('DESTINO');
    await svc.listPorts('FLUVIAL');
    await svc.upsertPort({ code: 'pecll', name: 'Callao' });
    await svc.upsertPort({ code: 'cnsha', name: 'Shanghai', countryCode: 'cn', type: 'origen', status: 'activo' });
    await svc.deletePort('pecll');

    await svc.listCustomsOffices();
    await svc.upsertCustomsOffice({ code: '118', name: 'Marítima Callao' });
    await svc.upsertCustomsOffice({ code: '235', name: 'Aérea Callao', isActive: false });
    await svc.deleteCustomsOffice('118');

    await svc.listAuthorizedBanks();
    await svc.upsertAuthorizedBank({ code: '002', name: 'BCP' });
    await svc.upsertAuthorizedBank({ code: '011', name: 'BBVA', isActive: false });
    await svc.deleteAuthorizedBank('002');

    await svc.listVuceEntities();
    await svc.upsertVuceEntity({ code: 'SENASA', name: 'Senasa', sector: 'AGRARIO' });
    await svc.upsertVuceEntity({ code: 'DIGESA', name: 'Digesa', sector: 'SALUD', isActive: false });
    await svc.deleteVuceEntity('SENASA');

    expect(prisma.port.findMany).toHaveBeenCalledTimes(5);
  });

  it('cubre tipos de cambio incluyendo update no encontrado y syncTodayExchangeRate con fetch ok y fallback', async () => {
    const prisma = createPrismaMock();
    const svc = new MasterDataService(prisma as never);

    await svc.listExchangeRates();
    await svc.createExchangeRate({ baseCurrency: 'usd', quoteCurrency: 'pen', rate: 3.8, date: '2026-10-01' });
    await svc.createExchangeRate({ baseCurrency: 'usd', quoteCurrency: 'pen', rate: 3.81, date: '2026-10-01', source: 'SBS' });
    await svc.updateExchangeRate('er1', { rate: 3.82, source: 'MANUAL' });
    await svc.updateExchangeRate('er1', { rate: 3.83 });
    prisma.exchangeRate.findUnique.mockResolvedValueOnce(null);
    await expect(svc.updateExchangeRate('missing', { rate: 3.8 })).rejects.toThrow(NotFoundException);
    await svc.deleteExchangeRate('er1');

    // syncTodayExchangeRate con fetch exitoso
    jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ venta: 3.79 }),
    } as any);
    await svc.syncTodayExchangeRate();

    // syncTodayExchangeRate con fetch !ok
    jest.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: false } as any);
    await svc.syncTodayExchangeRate();

    // syncTodayExchangeRate con error de red y fallback en DB
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('network'));
    prisma.exchangeRate.findFirst.mockResolvedValueOnce({ rate: 3.77, source: 'DB_LAST' });
    await svc.syncTodayExchangeRate();

    // syncTodayExchangeRate con error de red sin fallback en DB
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('network'));
    prisma.exchangeRate.findFirst.mockResolvedValueOnce(null);
    await svc.syncTodayExchangeRate();
  });

  it('cubre listPartners (con y sin término/rol), getPartner, createPartner y updatePartner con sincronización', async () => {
    const prisma = createPrismaMock();
    const svc = new MasterDataService(prisma as never);

    // listPartners sin término
    prisma.businessPartner.findMany.mockResolvedValueOnce([{ id: 'p1' }]);
    prisma.partnerContact.findMany.mockResolvedValueOnce([{ partner_id: 'p1', name: 'Ana' }]);
    prisma.partnerAddress.findMany.mockResolvedValueOnce([{ partner_id: 'p1', address: 'Av 1' }]);
    const res1 = await svc.listPartners('c1', 'cliente');
    expect(res1[0].primary_contact).toBeTruthy();

    // listPartners con término y sin rol, resultado vacío
    prisma.$queryRaw.mockResolvedValueOnce([]);
    const res2 = await svc.listPartners('c1', undefined, 'acme');
    expect(res2).toEqual([]);

    // listPartners con término y rol
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 'p2' }]);
    await svc.listPartners('c1', 'proveedor', 'acme');

    // getPartner not found y encontrado
    prisma.businessPartner.findFirst.mockResolvedValueOnce(null);
    await expect(svc.getPartner('c1', 'missing')).rejects.toThrow(NotFoundException);
    prisma.businessPartner.findFirst.mockResolvedValueOnce({
      id: 'p1',
      doc_number: '20100070970',
      country_code: 'PE',
      currency_code: 'PEN',
      addresses: [],
      contacts: [],
      bank_accounts: [],
    });
    const p = await svc.getPartner('c1', 'p1');
    expect(p.primary_contact).toBeNull();

    // createPartner duplicado
    prisma.businessPartner.findFirst.mockResolvedValueOnce({ id: 'p1' });
    await expect(
      svc.createPartner('c1', { docType: '1', docNumber: '12345678', legalName: 'Empresa SAC', roles: ['CLIENTE'] }),
    ).rejects.toThrow(ConflictException);

    // createPartner completo con proveedor exterior y fallo en foreignSupplier.upsert
    prisma.businessPartner.findFirst.mockResolvedValueOnce(null);
    prisma.foreignSupplier.upsert.mockRejectedValueOnce(new Error('warn'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await svc.createPartner('c1', {
      docType: '0',
      docNumber: 'CN-001',
      legalName: 'Shenzhen Co',
      tradeName: 'Shenzhen',
      countryCode: 'CN',
      address: 'Road 1',
      city: 'Shenzhen',
      postalCode: '518000',
      contactName: 'Li',
      email: 'li@example.com',
      phone: '123456',
      website: 'https://example.com',
      roles: ['PROVEEDOR_EXTERIOR'],
      paymentTerms: 'CREDITO 30',
      allowsDiscount: true,
      creditLimit: 5000,
      currencyCode: 'USD',
      bankName: 'Bank of China',
      accountNumber: '000111',
      swiftCode: 'BKCHCNBJ',
      isRelated: true,
      vesselName: 'MSC',
      voyageNumber: 'V1',
      blNumber: 'BL1',
      portOrigin: 'CNSHA',
    });

    // createPartner mínimo local
    prisma.businessPartner.findFirst.mockResolvedValueOnce(null);
    await svc.createPartner('c1', {
      docType: '1',
      docNumber: '12345678',
      legalName: 'Local SAC',
      hasCredit: false,
      paymentTerms: 'CONTADO',
    });

    // updatePartner actualizando existentes y sincronizando foreignSupplier
    prisma.businessPartner.findFirst.mockResolvedValue({
      id: 'p1',
      doc_number: 'CN-001',
      country_code: 'CN',
      currency_code: 'USD',
      address: 'Old',
      email: 'old@e.com',
      phone: '999',
      addresses: [],
      contacts: [],
      bank_accounts: [],
    });
    prisma.partnerAddress.findFirst.mockResolvedValueOnce({ id: 'a1', address: 'Old' });
    prisma.partnerContact.findFirst.mockResolvedValueOnce({ id: 'c1' });
    prisma.partnerBankAccount.findFirst.mockResolvedValueOnce({ id: 'b1' });
    prisma.foreignSupplier.findFirst.mockResolvedValueOnce({ id: 'fs1' });

    await svc.updatePartner('c1', 'p1', {
      legalName: 'New Name',
      tradeName: 'New Trade',
      countryCode: 'US',
      address: 'New Addr',
      city: 'Miami',
      postalCode: '33101',
      email: 'new@e.com',
      phone: '888',
      website: 'https://new.com',
      roles: ['PROVEEDOR_EXTERIOR'],
      paymentTerms: 'CONTADO',
      allowsDiscount: false,
      creditLimit: 1000,
      currencyCode: 'USD',
      isActive: true,
      contactName: 'John',
      bankName: 'Chase',
      accountNumber: '999',
      swiftCode: 'CHASUS33',
      isRelated: false,
      vesselName: 'V2',
      voyageNumber: 'VY2',
      blNumber: 'BL2',
      portOrigin: 'USMIA',
    });

    // updatePartner creando subregistros nuevos cuando no existen
    prisma.partnerAddress.findFirst.mockResolvedValueOnce(null);
    prisma.partnerContact.findFirst.mockResolvedValueOnce(null);
    prisma.partnerBankAccount.findFirst.mockResolvedValueOnce(null);
    prisma.foreignSupplier.findFirst.mockRejectedValueOnce(new Error('sync err'));
    await svc.updatePartner('c1', 'p1', {
      hasCredit: true,
      paymentTerms: 'CREDITO',
      city: 'Lima',
      contactName: 'Maria',
      bankName: 'BCP',
    });

    // deletePartner
    await svc.deletePartner('c1', 'p1');
  });

  it('cubre partnerTaxStatus, addAddress/Contact/BankAccount, changePartnerRecord, servicios aduaneros y agentes', async () => {
    const prisma = createPrismaMock();
    prisma.businessPartner.findFirst.mockResolvedValue({
      id: 'p1',
      doc_number: '20100070970',
      addresses: [],
      contacts: [],
      bank_accounts: [],
    });
    const svc = new MasterDataService(prisma as never);

    await svc.getPartnerTaxStatus('c1', 'p1');
    await svc.upsertPartnerTaxStatus('c1', 'p1', {
      indicator: 'BUEN_CONTRIBUYENTE',
      value: true,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      source: 'SUNAT',
      updatedBy: 'u1',
    });
    await svc.upsertPartnerTaxStatus('c1', 'p1', {
      indicator: 'AGENTE_RETENCION',
      value: false,
      validFrom: '2026-01-01',
    });

    await svc.addAddress('c1', 'p1', { address: 'Av. Arequipa 100' });
    await svc.addContact('c1', 'p1', { name: 'Carlos', email: 'c@e.com' });
    await svc.addBankAccount('c1', 'p1', { bankName: 'BCP', accountNumber: '191123456' });

    // changePartnerRecord errores y variantes
    await expect(svc.changePartnerRecord('c1', 'p1', 'invalid', 'r1')).rejects.toThrow(NotFoundException);

    prisma.$transaction.mockImplementationOnce(async (fn: any) =>
      fn({
        $queryRaw: jest.fn(),
        businessPartner: { findFirst: jest.fn().mockResolvedValue(null) },
      }),
    );
    await expect(svc.changePartnerRecord('c1', 'p1', 'addresses', 'r1')).rejects.toThrow(NotFoundException);

    prisma.$transaction.mockImplementationOnce(async (fn: any) =>
      fn({
        $queryRaw: jest.fn(),
        businessPartner: { findFirst: jest.fn().mockResolvedValue({ id: 'p1' }) },
        partnerAddress: { findFirst: jest.fn().mockResolvedValue(null) },
      }),
    );
    await expect(svc.changePartnerRecord('c1', 'p1', 'addresses', 'r1')).rejects.toThrow(NotFoundException);

    // changePartnerRecord update contact isPrimary=true
    prisma.$transaction.mockImplementationOnce(async (fn: any) =>
      fn({
        $queryRaw: jest.fn(),
        businessPartner: { findFirst: jest.fn().mockResolvedValue({ id: 'p1' }), update: jest.fn() },
        partnerContact: {
          findFirst: jest.fn().mockResolvedValue({ id: 'c1', email: 'a@b.com', phone: '999' }),
          updateMany: jest.fn(),
          update: jest.fn().mockResolvedValue({ id: 'c1' }),
        },
      }),
    );
    await svc.changePartnerRecord('c1', 'p1', 'contacts', 'c1', { name: 'Nuevo', isPrimary: true });

    // changePartnerRecord delete bank-accounts
    prisma.$transaction.mockImplementationOnce(async (fn: any) =>
      fn({
        $queryRaw: jest.fn(),
        businessPartner: { findFirst: jest.fn().mockResolvedValue({ id: 'p1' }) },
        partnerBankAccount: {
          findFirst: jest.fn().mockResolvedValue({ id: 'b1', bank_country: 'PE' }),
          delete: jest.fn().mockResolvedValue({ id: 'b1' }),
        },
      }),
    );
    await svc.changePartnerRecord('c1', 'p1', 'bank-accounts', 'b1');

    // listCustomsServices, upsertCustomsService (create y update), deleteCustomsService
    prisma.inventoryProduct.findUnique.mockResolvedValueOnce(null);
    prisma.inventoryProduct.create.mockRejectedValueOnce(new Error('dup'));
    await svc.listCustomsServices('c1');

    prisma.inventoryProduct.findUnique.mockResolvedValueOnce({
      id: 'ip1',
      category: 'SERVICIOS_ADUANEROS',
      sunat_unit_code: 'ZZ',
      tax_affectation: '10',
      cost_price: 100,
      sale_price: 120,
      is_active: true,
    });
    await svc.upsertCustomsService('c1', { sku: 'srv-1', description: 'Servicio 1' });
    prisma.inventoryProduct.findUnique.mockResolvedValueOnce(null);
    await svc.upsertCustomsService('c1', { sku: 'srv-2', description: 'Servicio 2', costPrice: 200, salePrice: 250, isActive: false });
    prisma.inventoryProduct.findUnique.mockResolvedValueOnce({ id: 'ip2' });
    await svc.deleteCustomsService('c1', 'srv-2');
    prisma.inventoryProduct.findUnique.mockResolvedValueOnce(null);
    await expect(svc.deleteCustomsService('c1', 'missing')).rejects.toThrow(NotFoundException);

    // customsBrokers: curate (>100), list, upsert (errores y válido), delete (not found y ok)
    prisma.customsBroker.count.mockResolvedValueOnce(150);
    await svc.listCustomsBrokers();

    await expect(svc.upsertCustomsBroker({ brokerCode: '0014', businessName: 'AB', jurisdiction: 'CALLAO' })).rejects.toThrow(ConflictException);
    await expect(svc.upsertCustomsBroker({ brokerCode: '0014', businessName: '12345', jurisdiction: 'CALLAO' })).rejects.toThrow(ConflictException);
    await svc.upsertCustomsBroker({ brokerCode: '0014', businessName: 'Agencia Peru SAC', jurisdiction: 'CALLAO', mandateActive: false });

    prisma.customsBroker.findUnique.mockResolvedValueOnce(null);
    await expect(svc.deleteCustomsBroker('9999')).rejects.toThrow(NotFoundException);
    prisma.customsBroker.findUnique.mockResolvedValueOnce({ broker_code: '0014' });
    await svc.deleteCustomsBroker('0014');
  });
});
