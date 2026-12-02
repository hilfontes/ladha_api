import { Injectable, Logger } from '@nestjs/common';
import {
  INotifier,
  NotificationEvent,
} from '@/shared/application/ports/notifier.port';

/**
 * Regista as notificações no log em vez de as enviar.
 * TODO(UC-18): substituir por um envio de email (fila + templates).
 */
@Injectable()
export class LoggingNotifier implements INotifier {
  private readonly logger = new Logger('Notifications');

  notify(event: NotificationEvent): Promise<void> {
    // Os links com tokens (convites) não ficam nos logs.
    const safe =
      'activationUrl' in event
        ? { ...event, activationUrl: '[omitido: contém o token]' }
        : event;
    this.logger.log(`[pendente UC-18] ${JSON.stringify(safe)}`);
    return Promise.resolve();
  }
}
