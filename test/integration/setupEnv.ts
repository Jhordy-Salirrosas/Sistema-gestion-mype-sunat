/**
 * Entorno de las pruebas de integración de customs e inventory.
 *
 * La configuración principal de Jest aplica `test/setup.ts`, que fija
 * `DATABASE_URL` a una URL simulada. Este archivo se ejecuta después (mismo
 * arreglo `setupFiles`) y la re-apunta al PostgreSQL de pruebas, sin alterar
 * el `.env` del proyecto ni la configuración de nadie más.
 */
const url = process.env.TEST_DATABASE_URL;

if (url) {
  process.env.DATABASE_URL = url;
  process.env.DIRECT_URL = url;
}

process.env.PGSSLMODE ??= 'disable';
