import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { CalificacionesInfraModule } from './calificaciones-infra.module';
import { CalificacionesAdminController } from './controller/calificaciones-admin.controller';
import { InvitacionCalificacionController } from './controller/invitacion-calificacion.controller';
import { CalificacionesService } from './service/calificaciones.service';

/**
 * Módulo HTTP de calificación del servicio.
 *
 * El controlador de invitación se registra ANTES que el administrativo para
 * que `/calificaciones/invitacion` no sea capturado por `/calificaciones/:id`.
 */
@Module({
  imports: [AuthModule, CalificacionesInfraModule],
  controllers: [
    InvitacionCalificacionController,
    CalificacionesAdminController,
  ],
  providers: [CalificacionesService],
  exports: [CalificacionesService],
})
export class CalificacionesModule {}
