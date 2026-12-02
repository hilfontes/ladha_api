import {
  INestApplication,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { EnvironmentVariables } from './config/env.validation';
import { GlobalExceptionFilter } from './shared/presentation/filters/global-exception.filter';
import { TransformResponseInterceptor } from './shared/presentation/interceptors/transform-response.interceptor';

/**
 * Configuração HTTP partilhada entre `main.ts` e os testes e2e, para que os
 * testes exercitem exactamente o mesmo pipeline (prefixo, versão, validação,
 * filtro de erros e envelope de resposta).
 */
export function configureApp(app: INestApplication): void {
  const config =
    app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);

  // Os cartazes são carregados pelo frontend (outra origem).
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({
    origin: config.get('ALLOWED_ORIGINS', { infer: true }).split(','),
    credentials: true,
  });

  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(
    new GlobalExceptionFilter(config.get('ERRORS_BASE_URL', { infer: true })),
  );
  app.useGlobalInterceptors(new TransformResponseInterceptor());
}
