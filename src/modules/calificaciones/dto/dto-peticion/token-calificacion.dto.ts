import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** Forma del token entregado al cliente: 32 bytes en hexadecimal. */
export const PATRON_TOKEN_CALIFICACION = /^[a-f0-9]{64}$/i;

/**
 * Token de invitación recibido por query.
 *
 * Es opcional en el DTO porque el `POST` acepta además la cabecera
 * `X-Rating-Token`; el controlador exige que llegue por una de las dos vías y
 * valida el formato con el mismo patrón.
 */
export class TokenCalificacionQueryDto {
  @ApiPropertyOptional({
    description:
      'Token de la invitación (64 caracteres hexadecimales). También se acepta en la cabecera X-Rating-Token.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'El token debe ser un texto' })
  @Matches(PATRON_TOKEN_CALIFICACION, {
    message: 'El token de calificación no es válido',
  })
  token?: string;
}
