import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe, Logger } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  // rawBody: the cron HMAC (SRS Section 2.6) is computed over the exact request bytes.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });

  // Respect single reverse-proxy hop for accurate client IP rate limiting
  app.set?.('trust proxy', 1);

  // Cookie parser for secure session cookies
  app.use(cookieParser());

  // The database exception filter (incl. FR-8.4 quota codes) is registered as APP_FILTER in AppModule.

  // Global prefix for all API endpoints (with well-known excluded for RFC 9116)
  app.setGlobalPrefix('api', {
    exclude: ['.well-known/(.*)'],
  });

  // Strict runtime validation & sanitization (disable implicit coercion so "false" cannot coerce to true)
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
    }),
  );

  // Cross-Origin Resource Sharing (CORS) with frontend
  const frontendOrigin = process.env.FRONTEND_URL || 'http://localhost:3000';
  const allowedOrigins =
    process.env.NODE_ENV === 'production'
      ? [frontendOrigin]
      : Array.from(new Set([frontendOrigin, 'http://localhost:3000']));
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'x-organization-id',
      'x-program-id',
      'x-guest-signature',
      'x-cron-timestamp',
      'x-cron-signature',
    ],
  });

  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3001;
  await app.listen(port, '0.0.0.0');
  logger.log(`BugBountyTracker API running on http://127.0.0.1:${port}/api`);
}

// Not awaited: Vercel takes over the server only after this file has finished loading, so waiting here would hang every request.
bootstrap().catch((err: unknown) => {
  new Logger('Bootstrap').error('API failed to start.', err instanceof Error ? err.stack : String(err));
  process.exit(1);
});
