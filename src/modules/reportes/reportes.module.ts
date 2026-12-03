import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { ReportesController } from './controller/reportes.controller';
import { ReportesRepository } from './repository/reportes.repository';
import { ReportesService } from './service/reportes.service';

/**
 * Reportes financieros (HE-09). Importa `AuthModule` porque los guards del
 * controller dependen de `PersonalJwtService` exportado por ese módulo.
 */
@Module({
  imports: [AuthModule],
  controllers: [ReportesController],
  providers: [ReportesRepository, ReportesService],
})
export class ReportesModule {}
