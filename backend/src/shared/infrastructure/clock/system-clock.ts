import { Injectable } from '@nestjs/common';
import { IClock } from '@/shared/application/ports/clock.port';

@Injectable()
export class SystemClock implements IClock {
  now(): Date {
    return new Date();
  }
}
