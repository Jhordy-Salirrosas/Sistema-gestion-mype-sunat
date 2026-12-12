/**
 * Base de las pruebas de integración: reutiliza el arranque de la aplicación
 * con Prisma real sobre el PostgreSQL de pruebas, definido para las pruebas
 * funcionales, para no duplicar la configuración del contenedor Nest.
 *
 * Diferencia conceptual: las funcionales recorren el endpoint HTTP completo;
 * las de integración ejercitan la costura entre módulos (servicio ↔ Prisma ↔
 * eventos), incluida concurrencia y transacciones.
 */
export {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  testDatabaseUrl,
  type FunctionalContext as IntegrationContext,
} from '../../functional/support/functionalApp';
