import { Injectable } from '@nestjs/common';
import * as crypto from 'node:crypto';

/** Entropía del token de calificación: 32 bytes (256 bits). */
export const BYTES_TOKEN_CALIFICACION = 32;

/** Horas de vigencia por defecto (30 días). */
export const HORAS_EXPIRACION_POR_DEFECTO = 720;

/** Tope de vigencia configurable (1 año). */
export const HORAS_EXPIRACION_MAXIMAS = 8760;

/**
 * Generación y verificación de tokens de calificación.
 *
 * El token en claro solo existe en memoria y en el enlace enviado por correo:
 * la base de datos guarda su hash SHA-256. Cada token es único e
 * impredecible (`crypto.randomBytes`) y su vigencia es configurable con
 * `CALIFICACIONES_TOKEN_EXPIRACION_HORAS`.
 */
@Injectable()
export class CalificacionTokenService {
  /** Token criptográficamente seguro en hexadecimal (64 caracteres). */
  generarToken(): string {
    return crypto.randomBytes(BYTES_TOKEN_CALIFICACION).toString('hex');
  }

  /** Hash SHA-256 hexadecimal del token. Es lo único que se persiste. */
  hashearToken(token: string): string {
    return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  }

  /** Horas de vigencia configuradas, con valor por defecto seguro. */
  obtenerHorasExpiracion(): number {
    const crudo = process.env.CALIFICACIONES_TOKEN_EXPIRACION_HORAS;
    const valor = Number(crudo);

    if (!Number.isInteger(valor) || valor <= 0) {
      return HORAS_EXPIRACION_POR_DEFECTO;
    }

    return Math.min(valor, HORAS_EXPIRACION_MAXIMAS);
  }

  /** Instante de expiración calculado siempre desde el reloj del servidor. */
  calcularExpiracion(ahora: Date = new Date()): Date {
    return new Date(
      ahora.getTime() + this.obtenerHorasExpiracion() * 60 * 60 * 1000,
    );
  }
}
