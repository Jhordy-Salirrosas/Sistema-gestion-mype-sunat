import { randomInt } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../../../src/appModule';
import { PrismaService } from '../../../src/database/prismaService';
import { SessionMembershipService } from '../../../src/modules/auth/application/services/sessionMembershipService';
import { QueueService } from '../../../src/modules/resilience/infrastructure/queue/queue.service';
import {
  TOKEN_SERVICE_PORT,
  type TokenServicePort,
} from '../../../src/modules/auth/domain/ports/tokenServicePort';

/**
 * Base común de las pruebas funcionales (API + PostgreSQL real de pruebas).
 *
 * - Si no existe `TEST_DATABASE_URL`, la suite se omite en lugar de fallar:
 *   así `npm test` sigue funcionando en equipos sin base local.
 * - Solo se sustituyen las piezas que no aportan al flujo funcional:
 *   la cola (Redis) y la pertenencia de sesión. Prisma y los servicios de
 *   negocio son los reales, que es justamente lo que estas pruebas verifican.
 */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
}
export const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

export interface FunctionalContext {
  app: INestApplication;
  prisma: PrismaService;
  tokenFor: (companyId?: string) => string;
}

export async function bootFunctionalApp(): Promise<FunctionalContext> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(QueueService)
    .useValue({
      enqueueInvoiceInTx: jest.fn(),
      registerSirePeriodsWorker: jest.fn().mockResolvedValue('functional-worker'),
      registerSirePeriodsDlqWorker: jest
        .fn()
        .mockResolvedValue('functional-dlq-worker'),
    })
    .overrideProvider(SessionMembershipService)
    .useValue({ resolve: jest.fn(async (payload: unknown) => payload) })
    .compile();

  const app = moduleFixture.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();

  const prisma = app.get(PrismaService);
  const tokenService = app.get<TokenServicePort>(TOKEN_SERVICE_PORT);

  const tokenFor = (companyId?: string): string =>
    tokenService.signToken({
      sub: 'functional-admin',
      email: 'admin.functional@mype.test',
      role: 'ADMIN',
      ...(companyId ? { companyId } : {}),
    } as never);

  return { app, prisma, tokenFor };
}

/**
 * Devuelve un puerto de origen utilizable del maestro global.
 *
 * El catálogo de puertos es dato compartido: si otra suite lo deja con un solo
 * registro, fijar un código en el test lo vuelve frágil. Aquí se resuelve el
 * catálogo real y, si no hay ninguno apto, se da de alta PECLL (Callao), que
 * es un puerto AMBOS y sirve como origen.
 */
export async function resolveActiveOriginPort(
  app: INestApplication,
  token: string,
): Promise<string> {
  const request = (await import('supertest')).default;
  const list = await request(app.getHttpServer())
    .get('/api/v1/master-data/ports')
    .set('Authorization', `Bearer ${token}`);
  const rows = Array.isArray(list.body)
    ? (list.body as Array<{ code: string; type?: string; status?: string }>)
    : [];
  const usable = rows.find(
    (row) => row.status !== 'INACTIVO' && (row.type ?? 'AMBOS') !== 'DESTINO',
  );
  if (usable) return usable.code;

  await request(app.getHttpServer())
    .put('/api/v1/master-data/ports')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: 'PECLL', name: 'Callao', countryCode: 'PE', type: 'AMBOS' })
    .expect(200);
  return 'PECLL';
}

/** Empresa nueva por corrida para no chocar con datos existentes. */export async function createTestCompany(prisma: PrismaService, tag: string) {
  // RUC único: 9 dígitos aleatorios tras el prefijo 20. Antes se usaba
  // `Date.now()`, y dos suites en paralelo que creaban su empresa en el mismo
  // milisegundo chocaban en la restricción UNIQUE de `companies.ruc`.
  const suffix = String(randomInt(0, 1_000_000_000)).padStart(9, '0');
  const company = await prisma.company.create({
    data: {
      ruc: `20${suffix}`,
      legal_name: `Empresa Functional ${tag}`,
      sunat_issuer_username: 'MODDATOS',
      sunat_issuer_password_enc: 'local',
    },
  });

  // El control de acceso exige que el rol exista en la empresa; sin esto la
  // API responde 400 «El rol no pertenece a la empresa.».
  for (const code of [
    'ADMIN',
    'CONTADOR',
    'OPERADOR_FACTURACION',
    'OPERADOR_ADUANAS',
    'AUDITOR',
  ]) {
    await prisma.companyRole.create({
      data: { company_id: company.id, code, name: code, is_system: true },
    });
  }

  return company;
}

/**
 * Limpieza acotada a la empresa creada por la prueba. Se intenta en orden de
 * dependencia y se ignoran los modelos que esa suite no haya tocado.
 */
export async function cleanupCompany(prisma: PrismaService, companyId: string) {
  const db = prisma as unknown as Record<string, any>;

  // Las tablas de aduanas e inventario apuntan a Company con onDelete: Restrict.
  // Se borran por empresa en varias pasadas: los hijos con FK se resuelven en
  // pasadas posteriores, tras desaparecer sus padres (o por cascada).
  let tablas: string[] = [];
  try {
    const filas = await prisma.$queryRawUnsafe<Array<{ table_name: string }>>(
      `select table_name from information_schema.columns
       where column_name = 'company_id' and table_schema = 'public'`,
    );
    tablas = filas.map((f) => f.table_name);
  } catch {
    tablas = [];
  }

  for (let pasada = 0; pasada < 5; pasada += 1) {
    let borrados = 0;
    for (const tabla of tablas) {
      if (tabla === 'companies') continue;
      try {
        borrados += await prisma.$executeRawUnsafe(
          `delete from "${tabla}" where company_id = $1`,
          companyId,
        );
      } catch {
        // FK pendiente: se reintenta en la siguiente pasada.
      }
    }
    if (borrados === 0) break;
  }

  for (const attempt of [
    () => db.companyRole?.deleteMany({ where: { company_id: companyId } }),
    () => db.company?.delete({ where: { id: companyId } }),
  ]) {
    try {
      await attempt();
    } catch {
      // La suite no creó ese registro: se continúa con el siguiente.
    }
  }
}

