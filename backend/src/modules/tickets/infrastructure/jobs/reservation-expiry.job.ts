import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ExpireReservationsUseCase } from '../../application/use-cases/expire-reservations.use-case';
import {
  TICKET_SETTINGS,
  type TicketSettings,
} from '../../application/services/ticket-sales.service';

/**
 * UC-15 critério 2 — expira as reservas sem comprovativo a cada N minutos
 * (≤ 15). Com várias instâncias da API, a transição condicional garante que
 * cada reserva expira uma vez só.
 * TODO: com várias instâncias, mover para um scheduler único (cron/fila).
 */
@Injectable()
export class ReservationExpiryJob
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ReservationExpiryJob.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly expire: ExpireReservationsUseCase,
    @Inject(TICKET_SETTINGS) private readonly settings: TicketSettings,
  ) {}

  onApplicationBootstrap(): void {
    const minutes = this.settings.expiryIntervalMinutes;
    if (minutes <= 0) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), minutes * 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.expire.execute();
    } catch (error) {
      this.logger.error(`Reservation expiry failed: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
