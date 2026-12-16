import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe, BadRequestException } from '@nestjs/common';
import { AppModule } from './appModule';
import { HttpExceptionFilter } from './common/filters';
import { httpsOnlyMiddleware } from './common/middleware/httpsOnlyMiddleware';

/** Misma validación de entrada en producción y en las regresiones HTTP. */
export function applyGlobalValidation(app: import('@nestjs/common').INestApplication) {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      validationError: { target: false, value: false },
      exceptionFactory: (errors) => {
        const formattedErrors = errors.map((error) => {
          const rule = Object.keys(error.constraints || {})[0];
          const message = error.constraints
            ? error.constraints[rule]
            : 'Dato inválido';

          return {
            field: error.property,
            rule: rule,
            message: message,
          };
        });

        return new BadRequestException(formattedErrors);
      },
    }),
  );
}

export async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useBodyParser('json', { limit: '10mb' });
  app.useBodyParser('urlencoded', { limit: '10mb', extended: true });
  if (process.env.NODE_ENV === 'production') {
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
    app.use(httpsOnlyMiddleware);
  }

  const extraOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
    : [];

  // =========================================================================
  // CORS: LISTA EXPLÍCITA DE ORÍGENES
  // =========================================================================
  // Antes había `/\.vercel\.app$/` y `/\.pages\.dev$/`. Con `credentials: true`
  // esas regex autorizaban CUALQUIER sitio alojado en esos proveedores a
  // mandar peticiones con cookies de sesión (ver Docs/auditoria-hardcodeo.md,
  // hallazgo 3.1). Además, al cambiar de dominio el navegador enviaba otro
  // `Origin` y el preflight fallaba sin explicación.
  const corsOrigins = [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'http://localhost:3000',
    'https://syncsunat.tech',
    'https://www.syncsunat.tech',
    // Heredados: retirar cuando el dominio nuevo esté verificado (§ checklist).
    'https://fronted-sistema-mype-sunat.vercel.app',
    'https://sync-sunat.pages.dev',
    'https://05c15176.sync-sunat.pages.dev',
    ...extraOrigins,
  ];

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Tenant-Id', // Requerido por el interceptor del frontend de Carlos
      'Idempotency-Key', // Requerido por la creación idempotente de comprobantes (M1)
      'Accept',
    ],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    /**
     * `Content-Disposition` tiene que ser LEGIBLE desde el navegador.
     *
     * Por defecto CORS solo deja ver unas pocas cabeceras, y esta no está entre
     * ellas: el front no podía leer el nombre del archivo que mandaba el backend
     * y guardaba las descargas como "comprobante.xml", "comprobante.pdf" y
     * "comprobante.cdr.xml". El backend sí enviaba el nombre correcto
     * (20601234567-01-F001-32.xml); lo que faltaba era exponerlo.
     * Se detectó probando la descarga en el navegador el 31-10.
     */
    exposedHeaders: ['Content-Disposition'],
  });

  app.useGlobalFilters(new HttpExceptionFilter());

  applyGlobalValidation(app);

  // El balanceador reutiliza conexiones keep-alive. El default de 5 s de
  // Node cerraba sockets ociosos y el LB recibía ECONNRESET al reutilizarlos;
  // se reportaba como 502 en peticiones POST. 65 s queda por encima del idle
  // habitual de un proxy y headersTimeout debe ser mayor.
  const httpServer = app.getHttpServer();
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;

  const port = process.env.PORT ?? 3000;
  await app.listen(port, '0.0.0.0');
  console.log(`Servidor corriendo en el puerto: ${port}`);
}

if (require.main === module) {
  void bootstrap();
}
