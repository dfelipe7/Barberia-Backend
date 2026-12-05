import { Injectable, Logger, Optional } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import {
  CalificacionesRepository,
  type ReservaCalificable,
} from '../repository/calificaciones.repository';
import { CalificacionTokenService } from './calificacion-token.service';

/** Base por defecto del enlace de calificación (frontend local). */
export const URL_CALIFICACION_POR_DEFECTO = 'http://localhost:5173/calificar';

/** Escapa texto para incluirlo en el HTML del correo. */
export function escaparHtml(valor: string): string {
  return valor
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function quitarBarrasFinales(url: string): string {
  let fin = url.length;
  while (fin > 0 && url.codePointAt(fin - 1) === 47) {
    fin -= 1;
  }
  return url.slice(0, fin);
}

/**
 * Envía la invitación a calificar cuando una reserva pasa a COMPLETED.
 *
 * DISEÑO BEST-EFFORT
 * Cualquier fallo (sin correo, SMTP caído, error de BD) se registra y se
 * absorbe: completar la reserva NUNCA depende del envío. El reintento de
 * `completarReserva` vuelve a intentarlo.
 *
 * ANTI-DUPLICADOS
 * `enviadaEn` marca el envío exitoso. Si ya está fijado, no se reenvía. Si el
 * envío falló, queda NULL y el siguiente intento rota el token y reenvía.
 */
@Injectable()
export class InvitacionCalificacionService {
  private readonly logger = new Logger(InvitacionCalificacionService.name);

  constructor(
    private readonly calificacionesRepository: CalificacionesRepository,
    private readonly tokenService: CalificacionTokenService,
    @Optional() private readonly mailerService?: MailerService,
  ) {}

  /**
   * Punto de entrada desde el flujo de reservas. Nunca lanza.
   */
  async invitarSiCorresponde(reservaId: number): Promise<void> {
    try {
      await this.procesar(reservaId, false);
    } catch (error) {
      this.logger.error(
        `CALIFICACIONES: no se pudo enviar la invitación de la reserva ${reservaId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Genera el enlace único de calificación para incluirlo en el mensaje
   * consolidado de WhatsApp y envía el correo si el cliente tiene email.
   * Nunca lanza.
   */
  async invitarParaCompletado(reservaId: number): Promise<string | null> {
    try {
      return await this.procesar(reservaId, true);
    } catch (error) {
      this.logger.error(
        `CALIFICACIONES: no se pudo enviar la invitación de la reserva ${reservaId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private resolverCanalesEnvio(
    reserva: ReservaCalificable,
    reservaId: number,
    permitirSoloTelefono: boolean,
  ): {
    destinatario: string | null;
    puedeEnviarCorreo: boolean;
  } | null {
    const destinatario = reserva.cliente.email?.trim() || null;
    const tieneTelefono = Boolean(reserva.cliente.telefono?.trim());

    if (!destinatario && !(permitirSoloTelefono && tieneTelefono)) {
      this.logger.warn(
        `CALIFICACIONES: la reserva ${reservaId} no tiene correo de cliente; no se envía invitación`,
      );
      return null;
    }

    const puedeEnviarCorreo = Boolean(destinatario && this.mailerService);
    const puedeEnviarWhatsapp = permitirSoloTelefono && tieneTelefono;

    if (!puedeEnviarCorreo && !puedeEnviarWhatsapp) {
      if (!this.mailerService) {
        this.logger.warn(
          'CALIFICACIONES: MailerService no disponible; se omite la invitación',
        );
      }
      return null;
    }

    return { destinatario, puedeEnviarCorreo };
  }

  private async procesar(
    reservaId: number,
    permitirSoloTelefono: boolean,
  ): Promise<string | null> {
    if (!permitirSoloTelefono && !this.mailerService) {
      this.logger.warn(
        'CALIFICACIONES: MailerService no disponible; se omite la invitación',
      );
      return null;
    }

    const reserva =
      await this.calificacionesRepository.obtenerReservaParaCalificar(
        reservaId,
      );

    if (!reserva) {
      this.logger.warn(
        `CALIFICACIONES: la reserva ${reservaId} no existe en este negocio`,
      );
      return null;
    }

    if (reserva.status !== ReservationStatus.COMPLETED) {
      return null;
    }

    const canales = this.resolverCanalesEnvio(
      reserva,
      reservaId,
      permitirSoloTelefono,
    );
    if (!canales) {
      return null;
    }

    const existente =
      await this.calificacionesRepository.obtenerTokenPorReserva(reservaId);

    // Envío ya confirmado: repetir `completarReserva` no duplica el correo.
    if (existente?.enviadaEn) {
      return null;
    }

    const token = this.tokenService.generarToken();
    const tokenHash = this.tokenService.hashearToken(token);
    const expiraEn = this.tokenService.calcularExpiracion();

    const registro = existente
      ? await this.calificacionesRepository.rotarToken(
          existente.id,
          tokenHash,
          expiraEn,
        )
      : await this.calificacionesRepository.crearToken({
          reservaId,
          tokenHash,
          expiraEn,
        });

    if (canales.puedeEnviarCorreo && canales.destinatario) {
      if (permitirSoloTelefono) {
        // El canal WhatsApp necesita el enlace de inmediato aunque el SMTP tarde o falle en la nube.
        void this.enviarCorreo(canales.destinatario, reserva, token).catch(
          (err: unknown) => {
            this.logger.warn(
              `CALIFICACIONES: fallo correo en segundo plano para reserva ${reservaId}: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          },
        );
      } else {
        await this.enviarCorreo(canales.destinatario, reserva, token);
      }
    }

    // Solo se marca cuando el envío terminó bien (correo enviado o listo para WhatsApp).
    await this.calificacionesRepository.marcarInvitacionEnviada(
      registro.id,
      new Date(),
    );

    return this.construirEnlace(token, reserva.negocio.slug);
  }

  /** URL que consume el frontend. No contiene datos personales. */
  construirEnlace(token: string, negocioSlug: string): string {
    const base = quitarBarrasFinales(
      process.env.CALIFICACIONES_URL_BASE?.trim() ||
        `${process.env.FRONTEND_URL?.trim() || 'http://localhost:5173'}/calificar`,
    );

    return `${base}?token=${encodeURIComponent(token)}&negocio=${encodeURIComponent(negocioSlug)}`;
  }

  private async enviarCorreo(
    destinatario: string,
    reserva: ReservaCalificable,
    token: string,
  ): Promise<void> {
    const enlace = this.construirEnlace(token, reserva.negocio.slug);
    const servicio = reserva.servicio.nombre;
    const barbero = `${reserva.barbero.usuario.nombre} ${
      reserva.barbero.usuario.apellido ?? ''
    }`.trim();
    const fecha = reserva.date.toISOString().slice(0, 10);
    const negocio = reserva.negocio.nombre;
    const horas = this.tokenService.obtenerHorasExpiracion();

    await this.mailerService!.sendMail({
      to: destinatario,
      subject: `Califica tu servicio en ${negocio}`,
      text: [
        `Gracias por visitarnos en ${negocio}.`,
        `Servicio: ${servicio}`,
        `Profesional: ${barbero}`,
        `Fecha: ${fecha} ${reserva.startTime}`,
        '',
        'Cuéntanos cómo fue tu experiencia (1 a 5 estrellas):',
        enlace,
        '',
        `El enlace estará disponible durante ${horas} horas y solo permite una valoración.`,
      ].join('\n'),
      html: `
        <h2>¿Cómo fue tu servicio en ${escaparHtml(negocio)}?</h2>
        <p>Gracias por visitarnos. Tu opinión ayuda a mejorar la atención.</p>
        <ul>
          <li><strong>Servicio:</strong> ${escaparHtml(servicio)}</li>
          <li><strong>Profesional:</strong> ${escaparHtml(barbero)}</li>
          <li><strong>Fecha:</strong> ${escaparHtml(fecha)} ${escaparHtml(reserva.startTime)}</li>
        </ul>
        <p>Califica tu experiencia (1 a 5 estrellas):</p>
        <p><a href="${escaparHtml(enlace)}">Calificar servicio</a></p>
        <p><small>El enlace estará disponible durante ${horas} horas y solo permite una valoración.</small></p>
      `,
    });
  }
}
