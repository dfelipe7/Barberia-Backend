import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Longitud máxima del comentario permitida por el contrato. */
export const LONGITUD_MAXIMA_COMENTARIO = 500;

/**
 * Cuerpo para registrar una valoración.
 *
 * `estrellas` es OBLIGATORIA y entero de 1 a 5. `comentario` es opcional,
 * máximo 500 caracteres; se recorta y un texto vacío se trata como ausente.
 */
export class RegistrarCalificacionDto {
  @ApiProperty({
    example: 5,
    minimum: 1,
    maximum: 5,
    description: 'Calificación del servicio en estrellas (entero de 1 a 5)',
  })
  @Type(() => Number)
  @IsInt({
    message: 'La calificación debe ser un número entero entre 1 y 5',
  })
  @Min(1, { message: 'La calificación mínima es 1 estrella' })
  @Max(5, { message: 'La calificación máxima es 5 estrellas' })
  estrellas!: number;

  @ApiPropertyOptional({
    example: 'Excelente atención y puntualidad.',
    maxLength: LONGITUD_MAXIMA_COMENTARIO,
    description: 'Comentario opcional sobre el servicio recibido',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const limpio = value.trim();
    return limpio === '' ? undefined : limpio;
  })
  @IsString({ message: 'El comentario debe ser un texto' })
  @MaxLength(LONGITUD_MAXIMA_COMENTARIO, {
    message: 'El comentario no puede superar los 500 caracteres',
  })
  comentario?: string;
}
