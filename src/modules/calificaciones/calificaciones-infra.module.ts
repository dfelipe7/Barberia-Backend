import { Module } from '@nestjs/common';
import { CalificacionesRepository } from './repository/calificaciones.repository';
import { CalificacionTokenService } from './service/calificacion-token.service';
import { InvitacionCalificacionService } from './service/invitacion-calificacion.service';

/**
 * Infraestructura de calificaciones (sin HTTP).
 *
 * Separada del módulo HTTP para que `ReservasModule` pueda disparar la
 * invitación al completar una reserva sin crear un ciclo de módulos:
 *
 *   ReservasModule       → CalificacionesInfraModule
 *   CalificacionesModule → CalificacionesInfraModule + AuthModule
 *
 * `PrismaModule` y `NegociosModule` son globales; `MailerModule` también, y
 * `InvitacionCalificacionService` lo recibe como dependencia opcional.
 */
@Module({
  providers: [
    CalificacionesRepository,
    CalificacionTokenService,
    InvitacionCalificacionService,
  ],
  exports: [
    CalificacionesRepository,
    CalificacionTokenService,
    InvitacionCalificacionService,
  ],
})
export class CalificacionesInfraModule {}
