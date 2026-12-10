import { Global, Module } from '@nestjs/common';
import { AUDIT_TRAIL } from './application/ports/audit-trail.port';
import { CLOCK } from './application/ports/clock.port';
import { FILE_STORAGE } from './application/ports/file-storage.port';
import { IMAGE_PROCESSOR } from './application/ports/image-processor.port';
import { NOTIFIER } from './application/ports/notifier.port';
import { PDF_RENDERER } from './application/ports/pdf-renderer.port';
import { SETTINGS_STORE } from './application/ports/settings-store.port';
import { PrismaAuditTrail } from './infrastructure/audit/prisma-audit-trail';
import { SystemClock } from './infrastructure/clock/system-clock';
import { PrismaService } from './infrastructure/database/prisma.service';
import { LoggingNotifier } from './infrastructure/notifications/logging-notifier';
import { SharpImageProcessor } from './infrastructure/images/sharp-image-processor';
import { PuppeteerPdfRenderer } from './infrastructure/pdf/puppeteer-pdf-renderer';
import { PrismaSettingsStore } from './infrastructure/settings/prisma-settings.store';
import { ScryptPasswordHasher } from './infrastructure/security/scrypt-password-hasher';
import { LocalFileStorage } from './infrastructure/storage/local-file-storage';

const PROVIDERS = [
  PrismaService,
  ScryptPasswordHasher,
  { provide: CLOCK, useClass: SystemClock },
  { provide: AUDIT_TRAIL, useClass: PrismaAuditTrail },
  { provide: FILE_STORAGE, useClass: LocalFileStorage },
  { provide: IMAGE_PROCESSOR, useClass: SharpImageProcessor },
  { provide: PDF_RENDERER, useClass: PuppeteerPdfRenderer },
  { provide: NOTIFIER, useClass: LoggingNotifier },
  { provide: SETTINGS_STORE, useClass: PrismaSettingsStore },
];

@Global()
@Module({
  providers: PROVIDERS,
  exports: [
    PrismaService,
    ScryptPasswordHasher,
    CLOCK,
    AUDIT_TRAIL,
    FILE_STORAGE,
    IMAGE_PROCESSOR,
    PDF_RENDERER,
    NOTIFIER,
    SETTINGS_STORE,
  ],
})
export class SharedModule {}
