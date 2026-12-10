import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'node:path';
import { envValidationSchema } from './config/env.validation';
import { ActivitiesModule } from './modules/activities/activities.module';
import { AdminAuthModule } from './modules/admin-auth/admin-auth.module';
import { UPLOADS_PUBLIC_PREFIX } from './modules/activities/application/mappers/activity.mapper';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { LocationsModule } from './modules/locations/locations.module';
import { MembersModule } from './modules/members/members.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PortalAccessModule } from './modules/portal-access/portal-access.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SettingsModule } from './modules/settings/settings.module';
import { TicketsModule } from './modules/tickets/tickets.module';
import { UsersModule } from './modules/users/users.module';
import { SharedModule } from './shared/shared.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
    }),
    // Cartazes e outros ficheiros públicos (futuro: storage S3/MinIO com URL assinado).
    ServeStaticModule.forRoot({
      rootPath: join(process.cwd(), 'uploads'),
      serveRoot: UPLOADS_PUBLIC_PREFIX,
      serveStaticOptions: { fallthrough: false, index: false },
    }),
    SharedModule,
    AdminAuthModule,
    PortalAccessModule,
    LocationsModule,
    MembersModule,
    PaymentsModule,
    ActivitiesModule,
    TicketsModule,
    ReportsModule,
    SettingsModule,
    UsersModule,
    DashboardModule,
  ],
})
export class AppModule {}
