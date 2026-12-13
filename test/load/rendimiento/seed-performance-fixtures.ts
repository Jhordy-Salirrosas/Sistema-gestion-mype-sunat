import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../src/generated/client/client';

const DATABASE_URL = process.env.DATABASE_URL;
const COMPANY_ID = '5eaccb4e-a6ec-4f23-9909-85fe7fc9a87e';
const COMPANY_RUC = '20000000001';

if (!DATABASE_URL) {
  throw new Error('DATABASE_URL es obligatorio para cargar los fixtures.');
}

const database = new URL(DATABASE_URL);
if (
  database.hostname !== '127.0.0.1' ||
  database.port !== '55432' ||
  database.pathname !== '/performance_test'
) {
  throw new Error('Los fixtures solo se permiten en performance_test local.');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: DATABASE_URL }),
});

async function main() {
  await prisma.$connect();

  const company = await prisma.company.findUnique({
    where: { id: COMPANY_ID },
    select: { id: true },
  });
  if (!company) {
    throw new Error('No existe la empresa demo requerida para los fixtures.');
  }
  await prisma.company.update({
    where: { id: COMPANY_ID },
    data: {
      ruc: COMPANY_RUC,
      issuer_ruc: COMPANY_RUC,
      local_anexo: '0001',
      domicilio_fiscal: 'Domicilio ficticio para prueba de rendimiento',
      ubigeo_fiscal: '150101',
      departamento_fiscal: 'LIMA',
      provincia_fiscal: 'LIMA',
      distrito_fiscal: 'LIMA',
    },
  });

  await prisma.inventoryWarehouse.upsert({
    where: {
      company_id_warehouse_code: {
        company_id: COMPANY_ID,
        warehouse_code: 'ALM-01',
      },
    },
    update: { is_active: true },
    create: {
      company_id: COMPANY_ID,
      warehouse_code: 'ALM-01',
      description: 'Almacén ficticio de pruebas de rendimiento',
    },
  });
  await prisma.inventoryProduct.upsert({
    where: {
      company_id_sku: {
        company_id: COMPANY_ID,
        sku: 'RNF-SERV-001',
      },
    },
    update: {
      description: 'Servicio sintético de prueba de rendimiento',
      sunat_unit_code: 'NIU',
      is_inventory: false,
      is_service: true,
      tax_affectation: '10',
      sale_price: 118,
      is_active: true,
    },
    create: {
      company_id: COMPANY_ID,
      sku: 'RNF-SERV-001',
      description: 'Servicio sintético de prueba de rendimiento',
      sunat_unit_code: 'NIU',
      is_inventory: false,
      is_service: true,
      tax_affectation: '10',
      sale_price: 118,
    },
  });
  await prisma.invoiceSeries.upsert({
    where: {
      company_id_document_type_series: {
        company_id: COMPANY_ID,
        document_type: '01',
        series: 'F001',
      },
    },
    update: { is_active: true },
    create: {
      company_id: COMPANY_ID,
      document_type: '01',
      series: 'F001',
      current_correlative: 0,
      is_active: true,
    },
  });

  await prisma.accountingEntry.deleteMany({
    where: { company_id: COMPANY_ID, period: '2026-11' },
  });

  for (let index = 1; index <= 10; index++) {
    await prisma.accountingEntry.create({
      data: {
        company_id: COMPANY_ID,
        period: '2026-11',
        entry_number: index,
        entry_date: new Date('2026-11-15T12:00:00.000Z'),
        glosa: `Fixture rendimiento ${String(index).padStart(2, '0')}`,
        source_module: 'PERFORMANCE_TEST',
        idempotency_key: `performance-fixture-${index}`,
        total_debit: '118.00',
        total_credit: '118.00',
        is_balanced: true,
        lines: {
          create: [
            {
              line_order: 1,
              account_code: '1212',
              account_name: 'Cuentas por cobrar comerciales',
              debit_amount: '118.00',
              credit_amount: '0.00',
            },
            {
              line_order: 2,
              account_code: '701111',
              account_name: 'Ventas de mercaderias',
              debit_amount: '0.00',
              credit_amount: '118.00',
            },
          ],
        },
      },
    });
  }

  process.stdout.write(
    'Fixtures deterministas listos: emisor, almacén, servicio, serie fiscal y 10 asientos balanceados para PLE (periodo 2026-11).\n',
  );
}

main()
  .catch((error: unknown) => {
    process.stderr.write(
      `No se pudieron cargar los fixtures: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
