import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DomainError } from '@/shared/domain/errors/domain.error';

/** Resposta de erro no formato RFC 7807 (Problem Details). */
interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  /** Lista (validação HTTP) ou mapa por campo (validação de domínio). */
  errors?: string[] | Record<string, string[]>;
  /** Membros de extensão (ex.: duplicates). */
  [extension: string]: unknown;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  constructor(private readonly errorsBaseUrl: string) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const problem = this.toProblemDetail(exception, request.url);

    if (problem.status >= 500) {
      this.logger.error(
        { path: request.url, method: request.method },
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response
      .status(problem.status)
      .type('application/problem+json')
      .json(problem);
  }

  private toProblemDetail(exception: unknown, instance: string): ProblemDetail {
    if (exception instanceof DomainError) {
      return {
        type: `${this.errorsBaseUrl}/${this.toSlug(exception.code)}`,
        title: exception.code,
        status: exception.statusHint,
        detail: exception.message,
        instance,
        // Membros de extensão RFC 7807 (ex.: errors por campo, duplicates).
        ...exception.details,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const messages = this.extractMessages(body);
      return {
        type: `${this.errorsBaseUrl}/http-${status}`,
        title: exception.message,
        status,
        detail:
          messages.length > 1
            ? 'Validation failed'
            : (messages[0] ?? exception.message),
        instance,
        ...(messages.length > 1 ? { errors: messages } : {}),
      };
    }

    return {
      type: `${this.errorsBaseUrl}/internal-error`,
      title: 'Internal Server Error',
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      detail: 'Ocorreu um erro inesperado.',
      instance,
    };
  }

  private extractMessages(body: string | object): string[] {
    if (typeof body === 'string') return [body];
    if ('message' in body) {
      const { message } = body;
      if (Array.isArray(message)) return message.map((m) => String(m));
      if (typeof message === 'string') return [message];
    }
    return [];
  }

  private toSlug(code: string): string {
    return code.toLowerCase().replace(/_/g, '-');
  }
}
