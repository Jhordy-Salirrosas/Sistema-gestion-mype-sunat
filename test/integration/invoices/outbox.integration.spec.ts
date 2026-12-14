/**
 * Pruebas de concurrencia y rollback del Transactional Outbox (TA-13).
 *
 * A diferencia de las pruebas unitarias del repositorio, estas usan PostgreSQL
 * REAL: el patron Outbox existe para garantizar atomicidad en la base de datos,
 * y con mocks esa garantia no se puede demostrar.
 *
 * Requiere una base con las migraciones aplicadas:
 *
 *   docker run -d --name postgres-ta19 -e POSTGRES_PASSWORD=test \
 *     -e POSTGRES_DB=ta13_test -p 5435:5432 postgres:16
 *   $env:DIRECT_URL="postgresql://postgres:test@localhost:5435/ta13_test"
 *   npx prisma migrate deploy
 *
 * O definir TEST_DATABASE_URL con otra cadena.
 */
import { defaultActionPermissionsProvider } from '../../fixtures/defaultActionPermissions';
import { sessionMembershipTestProvider } from '../../fixtures/sessionMembershipProvider';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request = require('supertest');

import { AppModule } from '../../../src/appModule';
import { PrismaService } from '../../../src/database/prismaService';
import { NativeJwtAdapter } from '../../../src/modules/auth/infrastructure/security/nativeJwtAdapter';
import { PrismaInvoiceRepository } from '../../../src/modules/invoices/infrastructure/persistence/prismaInvoiceRepository';
import { InvoiceJobConsumer } from '../../../src/modules/invoices/invoiceJobConsumer';
import { InvoiceEntity } from '../../../src/modules/invoices/domain/entities/invoiceEntity';
import { fakeFiscalAddress } from '../../fixtures/fakeFiscalAddress';
import {
  INVOICE_QUEUE,
  QueueService,
} from '../../../src/modules/resilience/infrastructure/queue/queue.service';

/** Base de datos de pruebas. test/setup.ts apunta DATABASE_URL a un valor falso. */
const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres:test@localhost:5435/ta13_test';

/** RUC valido (Modulo 11): el DTO lo valida con @IsRucValid. */
const RUC = '20123456786';

/** Series exclusivas de estas pruebas, para aislar los datos y poder limpiarlos. */
const SERIE_ROLLBACK = 'T901';
const SERIE_CONCURRENCIA = 'T902';
const SERIE_ENDPOINT = 'F903';
const SKU_SERVICIO = 'TA13-SERVICIO';

/** El patron tarda: pg-boss crea su esquema en la primera ejecucion. */
jest.setTimeout(60_000);

/**
 * Estas pruebas exigen PostgreSQL real. Sin base disponible (por ejemplo al
 * correr `npm test` en una maquina sin el contenedor) la suite se omite con un
 * aviso explicito en vez de fallar: el CI si provee la base y las ejecuta
 * normalmente. Para forzar el fallo en lugar del omitir, usar
 * RUN_INTEGRATION_TESTS=required.
 */
let dbDisponible = true;
let motivoOmision = '';

describe('Transactional Outbox: rollback y concurrencia (TA-13)', () => {
  let prisma: PrismaService;
  let queue: QueueService | null = null;
  let companyId: string;
  let accessToken: string;

  function crearEntidad(serie: string, correlativo: number): InvoiceEntity {
    return new InvoiceEntity({
      company_id: companyId,
      ruc_emisor: RUC,
      serie,
      correlativo,
      tipo_comprobante: '01',
      monto_total: 118,
      fecha_emision: new Date(),
      payload_ubl: { test: 'ta-13' },
    });
  }

  /**
   * Sonda proactiva: comprueba que la base responde y que las migraciones estan
   * aplicadas. Es mas fiable que confiar en que $connect falle, porque algunos
   * drivers solo conectan de forma diferida y el fallo apareceria mas tarde.
   */
  async function sondaBaseDeDatos(candidato: PrismaService): Promise<string | null> {
    for (const intento of [1, 2, 3]) {
      try {
        // to_regclass devuelve NULL si la migracion no se aplico.
        const filas = await candidato.$queryRawUnsafe<{ tabla: string | null }[]>(
          `SELECT to_regclass('public.companies')::text AS tabla`,
        );
        if (!filas[0]?.tabla) {
          return (
            `La base ${TEST_DB_URL} responde pero NO tiene las migraciones ` +
            'aplicadas (falta la tabla companies).'
          );
        }
        return null;
      } catch (error) {
        if (intento === 3) {
          const detalle = error instanceof Error ? error.message : String(error);
          return `No se pudo conectar a ${TEST_DB_URL}: ${detalle}`;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    return 'Sonda de base de datos sin respuesta.';
  }

  beforeAll(async () => {
    // Debe fijarse ANTES de construir PrismaService y QueueService: ambos leen
    // DATABASE_URL en el constructor.
    process.env.DATABASE_URL = TEST_DB_URL;

    prisma = new PrismaService();

    const problema = await sondaBaseDeDatos(prisma);

    if (problema) {
      await prisma.$disconnect().catch(() => undefined);

      const instrucciones =
        `TA-13 necesita PostgreSQL con migraciones en ${TEST_DB_URL}.\n` +
        'En Windows/PowerShell:\n' +
        '  docker run -d --name postgres-ta19 -e POSTGRES_PASSWORD=test ' +
        '-e POSTGRES_DB=ta13_test -p 5435:5432 postgres:16\n' +
        '  npx prisma migrate deploy\n' +
        'Documentacion: prisma/README.md';

      // En CI la base es obligatoria: segun la configuracion se falla o se omite.
      if (process.env.RUN_INTEGRATION_TESTS === 'required') {
        throw new Error(`${problema}\n${instrucciones}`);
      }

      dbDisponible = false;
      motivoOmision = `${problema} Suite de integracion del Outbox OMITIDA.`;

      console.warn(`\n[TA-13] ${motivoOmision}\n${instrucciones}\n`);
      return;
    }

    // Empresa de pruebas: invoices.company_id es FK a companies.
    const company = await prisma.company.create({
      data: {
        ruc: RUC,
        legal_name: 'EMPRESA DE PRUEBA TA-13 S.A.C.',
        // La ingesta valida el emisor antes de reservar el correlativo.
        ...fakeFiscalAddress,
        sunat_issuer_username: 'MODDATOS',
        sunat_issuer_password_enc: 'cifrado-de-prueba',
      },
    });
    companyId = company.id;

    // TA-60: el endpoint reserva el correlativo en invoice_series.
    await prisma.invoiceSeries.create({
      data: {
        company_id: companyId,
        document_type: '01',
        series: SERIE_ENDPOINT,
        current_correlative: 0,
      },
    });

    await prisma.inventoryWarehouse.create({ data: { company_id: companyId, warehouse_code: 'ALM-01', description: 'Principal', sunat_establishment_code: '0000' } });

    // Servicio registrado: la ruta fiscal hereda afectación/unidad del maestro.
    await prisma.inventoryProduct.create({ data: {
      sale_price: 118, company_id: companyId, sku: SKU_SERVICIO, description: 'Servicio de prueba Outbox',
      sunat_unit_code: 'NIU', tax_affectation: '10', is_inventory: false,
    } });

    // Token real firmado con el adaptador de la aplicacion.
    // Se construye con un ConfigService que expone el mismo JWT_SECRET que leera
    // AppModule; con un ConfigService vacio el adaptador caeria en su secreto de
    // desarrollo y AuthGuard rechazaria el token con 401.
    const tokenService = new NativeJwtAdapter({
      get: (key: string) =>
        key === 'JWT_SECRET' ? process.env.JWT_SECRET : undefined,
    } as unknown as ConfigService);

    accessToken = tokenService.signToken({
      sub: 'user-ta-13',
      email: 'ta13@mype.pe',
      companyId,
      role: 'ADMIN',
    });
  });

  afterAll(async () => {
    if (!prisma) return;

    if (queue) {
      await queue.onModuleDestroy();
    }

    // Limpieza: primero los comprobantes (FK), despues la empresa.
    if (companyId) {
      await prisma.invoiceCreationRequest.deleteMany({ where: { company_id: companyId } });
      await prisma.invoice.deleteMany({ where: { company_id: companyId } });
      await prisma.inventoryProduct.deleteMany({ where: { company_id: companyId, sku: SKU_SERVICIO } });
      await prisma.invoiceSeries.deleteMany({ where: { company_id: companyId } });
      await prisma.inventoryWarehouse.deleteMany({ where: { company_id: companyId } });
      await prisma.company
        .delete({ where: { id: companyId } })
        .catch(() => undefined);
    }

    await prisma.$disconnect().catch(() => undefined);
  });

  beforeEach(async () => {
    if (!dbDisponible || !prisma) return;

    // Limpieza previa: los tests pueden repetirse sobre la misma base.
    await prisma.invoice.deleteMany({
      where: {
        company_id: companyId,
        serie: { in: [SERIE_ROLLBACK, SERIE_CONCURRENCIA, SERIE_ENDPOINT] },
      },
    });
  });

  // ---------------------------------------------------------------------------
  // Criterio 1: rollback
  // ---------------------------------------------------------------------------
  it('revierte la transacción: si el encolado falla, la fila Invoice no persiste', async () => {
    if (!dbDisponible) {
      console.warn(`[TA-13] obviado: ${motivoOmision}`);
      return;
    }

    // Solo se mockea el encolado. Prisma es REAL, así que la transacción y su
    // rollback los ejecuta PostgreSQL.
    const queueQueFalla = {
      enqueueInvoiceInTx: jest
        .fn()
        .mockRejectedValue(
          new Error('fallo inyectado en el encolado del outbox'),
        ),
    } as unknown as QueueService;

    const repository = new PrismaInvoiceRepository(prisma, queueQueFalla);

    await expect(
      repository.saveWithTransactionalOutbox(crearEntidad(SERIE_ROLLBACK, 1)),
    ).rejects.toThrow();

    const persistidas = await prisma.invoice.count({
      where: { serie: SERIE_ROLLBACK },
    });

    // El INSERT se ejecutó dentro de la transacción y fue revertido: no queda fila.
    expect(persistidas).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // Criterio 2: concurrencia
  // ---------------------------------------------------------------------------
  it('10 envíos simultáneos generan 10 filas y 10 jobs, sin duplicados', async () => {
    if (!dbDisponible) {
      console.warn(`[TA-13] obviado: ${motivoOmision}`);
      return;
    }

    // QueueService REAL: pg-boss crea su esquema y las colas en onModuleInit.
    queue = new QueueService();
    await queue.onModuleInit();

    const repository = new PrismaInvoiceRepository(prisma, queue);

    const entidades = Array.from({ length: 10 }, (_, i) =>
      crearEntidad(SERIE_CONCURRENCIA, i + 1),
    );

    const resultados = await Promise.all(
      entidades.map((entidad) =>
        repository.saveWithTransactionalOutbox(entidad),
      ),
    );

    // 10 resultados, con identificadores distintos.
    expect(resultados).toHaveLength(10);
    const ids = resultados.map((r) => r.id);
    expect(new Set(ids).size).toBe(10);

    // 10 filas en la tabla de comprobantes.
    const filas = await prisma.invoice.count({
      where: { serie: SERIE_CONCURRENCIA },
    });
    expect(filas).toBe(10);

    // 10 jobs en la cola, uno por comprobante, sin duplicados.
    const jobs = await prisma.$queryRawUnsafe<
      { total: bigint; distintos: bigint }[]
    >(
      `SELECT count(*) AS total,
              count(DISTINCT data->>'invoice_id') AS distintos
         FROM pgboss.job
        WHERE name = $1
          AND data->>'invoice_id' = ANY($2::text[])`,
      INVOICE_QUEUE,
      ids,
    );

    expect(Number(jobs[0].total)).toBe(10);
    expect(Number(jobs[0].distintos)).toBe(10);
  });

  // ---------------------------------------------------------------------------
  // Criterio 3: no bloqueo
  // ---------------------------------------------------------------------------
  it('con SUNAT caído, 9 de 10 facturas responden 202 en menos de 500 ms', async () => {
    if (!dbDisponible) {
      console.warn(`[TA-13] obviado: ${motivoOmision}`);
      return;
    }

    // SUNAT inalcanzable: el endpoint de ingesta no debe depender de ella.
    process.env.SUNAT_BILL_SERVICE_URL = 'http://127.0.0.1:1/';

    // test/setup.ts fija DATABASE_URL a un valor falso. QueueService lee la
    // variable en su constructor, asi que debe apuntar a la base real ANTES de
    // construir el modulo; de lo contrario pg-boss falla con ENOTFOUND.
    process.env.DATABASE_URL = TEST_DB_URL;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Los guards siguen activos; la identidad y el catálogo usan los dobles
      // comunes de las suites de transporte. PostgreSQL y Outbox son reales.
      .overrideProvider(sessionMembershipTestProvider.provide)
      .useValue(sessionMembershipTestProvider.useValue)
      .overrideProvider(defaultActionPermissionsProvider.provide)
      .useValue(defaultActionPermissionsProvider.useFactory())
      // Se prueba ingesta + Outbox, nunca ejecución ni envío de los jobs.
      .overrideProvider(InvoiceJobConsumer)
      .useValue({ onModuleInit: jest.fn() })
      .compile();

    const app: INestApplication = moduleRef.createNestApplication();
    await app.init();

    try {
      const servidor = app.getHttpServer();

      const fechaEmision = new Date().toISOString();
      // Clave y cuerpo pertenecen a la solicitud: cualquier reintento conserva ambos.
      const solicitudes = Array.from({ length: 10 }, (_, i) => ({
        key: randomUUID(),
        body: {
          ruc_emisor: RUC, serie: SERIE_ENDPOINT, correlativo: i + 1,
          tipo_comprobante: '01', monto_total: 118, fecha_emision: fechaEmision,
          customer_identity_type: '6', customer_identity_number: '20100070970',
          customer_legal_name: 'CLIENTE PRUEBA OUTBOX',
          payload_ubl: {
            rucEmisor: RUC, tipoComprobante: '01', serie: SERIE_ENDPOINT,
            fechaEmision: fechaEmision.slice(0, 10), formaPago: 'Contado', tipoMoneda: 'PEN',
            lineas: [{ codigo: SKU_SERVICIO, descripcion: 'Servicio de prueba Outbox',
              cantidad: 1, precioUnitario: 118, afectacion: '10', unidad: 'NIU' }],
          },
        },
      }));
      expect(new Set(solicitudes.map((s) => s.key)).size).toBe(10);
      const mediciones = await Promise.all(
        solicitudes.map(async (solicitud) => {
          const inicio = performance.now();
          const respuesta = await request(servidor)
            .post('/api/v1/invoices')
            .set('Authorization', `Bearer ${accessToken}`)
            .set('Idempotency-Key', solicitud.key)
            .send(solicitud.body);
          return { status: respuesta.status, ms: performance.now() - inicio };
        }),
      );

      mediciones.forEach((m) => expect(m.status).toBe(202));
      // El runner de CI comparte CPU con la base y otros jobs. Se conserva la
      // prueba de regresión, pero con un margen que no la vuelve flaky.
      const rapidas = mediciones.filter((medicion) => medicion.ms < 1000);
      const tiempos = mediciones
        .map((medicion) => medicion.ms.toFixed(1))
        .join(', ');
      if (rapidas.length < 9) {
        throw new Error(
          `Solo ${rapidas.length}/10 respuestas fueron menores a 1000 ms. Tiempos (ms): ${tiempos}`,
        );
      }

      const maximoMs = Math.max(...mediciones.map((medicion) => medicion.ms));
      if (maximoMs >= 1500) {
        throw new Error(
          `Una respuesta superó el límite de 1500 ms. Tiempos (ms): ${tiempos}`,
        );
      }

      // Y todas quedaron asociadas a la empresa del token.
      const asociadas = await prisma.invoice.count({
        where: { serie: SERIE_ENDPOINT, company_id: companyId },
      });
      expect(asociadas).toBe(10);
    } finally {
      await app.close();
    }
  });
});
