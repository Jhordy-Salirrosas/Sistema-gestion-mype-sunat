/**
 * Entorno de las pruebas E2E.
 *
 * POR QUÉ EXISTE
 *
 * `jest-e2e.json` no carga `test/setup.ts`, así que el proceso no recibía
 * variables y las suites tapaban Prisma con un doble de tres métodos. Cuando la
 * aplicación empezó a consultar de verdad, ese doble devolvía 500 en el login.
 *
 * Estas pruebas son de extremo a extremo: lo correcto es que hablen con la base
 * real de pruebas, igual que las de integración. Aquí se apunta `DATABASE_URL` a
 * `TEST_DATABASE_URL` (o al PostgreSQL local por defecto) antes de que arranque
 * NestJS.
 *
 * Si alguien define `DATABASE_URL` a mano, se respeta: la variable ya puesta gana.
 */
const url =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:test@localhost:5435/ta13_test';

// `dotenv` no pisa variables ya definidas, así que estas ganan sobre el `.env`
// del repositorio, que apunta a Supabase.
process.env.DATABASE_URL = url;
process.env.DIRECT_URL = url;

// El validador SFS se ejecuta en las suites de facturación.
process.env.PGSSLMODE ??= 'disable';
