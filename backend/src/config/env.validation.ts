import * as Joi from 'joi';

export interface EnvironmentVariables {
  NODE_ENV: 'development' | 'production' | 'test';
  PORT: number;
  ALLOWED_ORIGINS: string;
  ERRORS_BASE_URL: string;
  /** Dia do mês em que vence a quota mensal (UC-06). */
  DUES_DUE_DAY: number;
  /** postgresql://USER:PASSWORD@HOST:5432/ladha?schema=public */
  DATABASE_URL: string;
  /** Directório dos ficheiros privados (fotografias, fichas assinadas). */
  STORAGE_DIR: string;
  /** URL público do frontend (QR code de verificação dos recibos, UC-12 A3). */
  PUBLIC_APP_URL: string;
  /** RN-12: quem confirma um pagamento tem de ser diferente de quem o lançou. */
  PAYMENTS_SEGREGATION_OF_DUTIES: boolean;
  /** UC-15 — prazo da reserva de ingressos sem comprovativo (UC-19, por omissão 48 h). */
  TICKET_RESERVATION_HOURS: number;
  /** UC-15 A3 (nota) — confirmar automaticamente os pedidos gratuitos (por omissão não). */
  TICKETS_AUTO_CONFIRM_FREE: boolean;
  /** UC-15 critério 2 — intervalo do job de expiração (minutos, ≤ 15; 0 = desligado). */
  RESERVATION_EXPIRY_INTERVAL_MINUTES: number;
  /** UC-04 — segredo HMAC dos tokens de sessão do associado (≥ 32 caracteres). */
  MEMBER_SESSION_SECRET: string;
  /**
   * UC-A01 — segredo HMAC das sessões de administrador e base da chave que
   * cifra os segredos TOTP (≥ 32 caracteres). Mudá-lo obriga a refazer o 2FA.
   */
  ADMIN_SESSION_SECRET: string;
}

export const envValidationSchema = Joi.object<EnvironmentVariables>({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(4000),
  ALLOWED_ORIGINS: Joi.string().default('http://localhost:3000'),
  ERRORS_BASE_URL: Joi.string().uri().default('https://ladha.ao/errors'),
  DUES_DUE_DAY: Joi.number().integer().min(1).max(28).default(10),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .required(),
  STORAGE_DIR: Joi.string().default('storage'),
  PUBLIC_APP_URL: Joi.string().uri().default('http://localhost:3000'),
  PAYMENTS_SEGREGATION_OF_DUTIES: Joi.boolean().default(false),
  TICKET_RESERVATION_HOURS: Joi.number().integer().min(1).max(720).default(48),
  TICKETS_AUTO_CONFIRM_FREE: Joi.boolean().default(false),
  RESERVATION_EXPIRY_INTERVAL_MINUTES: Joi.number()
    .integer()
    .min(0)
    .max(15)
    .default(5),
  MEMBER_SESSION_SECRET: Joi.string()
    .min(32)
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.required(),
      otherwise: Joi.optional().default(
        'dev-only-member-session-secret-not-for-production',
      ),
    }),
  ADMIN_SESSION_SECRET: Joi.string()
    .min(32)
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.required(),
      otherwise: Joi.optional().default(
        'dev-only-admin-session-secret-not-for-production',
      ),
    }),
});
