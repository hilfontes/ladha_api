import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import type { Request } from 'express';
import { Observable, map } from 'rxjs';

/** Envelope de todas as respostas de sucesso da API. */
export interface ApiEnvelope<T> {
  data: T;
  timestamp: string;
  path: string;
}

@Injectable()
export class TransformResponseInterceptor<T> implements NestInterceptor<
  T,
  ApiEnvelope<T>
> {
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiEnvelope<T>> {
    const request = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      map((data) =>
        // Ficheiros (PDF, CSV, imagens) seguem sem envelope.
        data instanceof StreamableFile
          ? (data as unknown as ApiEnvelope<T>)
          : { data, timestamp: new Date().toISOString(), path: request.url },
      ),
    );
  }
}
