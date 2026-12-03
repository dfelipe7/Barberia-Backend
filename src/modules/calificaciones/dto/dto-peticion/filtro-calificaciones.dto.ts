import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
  Matches,
  IsISO8601,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** Campos por los que se puede ordenar el listado administrativo. */
export const ORDER_BY_CALIFICACIONES = ['creadoEn', 'estrellas'] as const;
export type OrderByCalificaciones = (typeof ORDER_BY_CALIFICACIONES)[number];

/**
 * Filtros y paginación del listado de valoraciones (solo administración).
 *
 * El rango `desde`/`hasta` filtra por la FECHA DE REGISTRO de la valoración,
 * no por la fecha de la cita.
 */
export class FiltroCalificacionesDto {
  @ApiPropertyOptional({
    example: 3,
    description: 'Identificador del profesional (barbero)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El identificador del barbero debe ser un entero' })
  @Min(1, { message: 'El identificador del barbero debe ser positivo' })
  barberoId?: number;

  @ApiPropertyOptional({
    example: 2,
    description: 'Identificador del servicio prestado',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El identificador del servicio debe ser un entero' })
  @Min(1, { message: 'El identificador del servicio debe ser positivo' })
  servicioId?: number;

  @ApiPropertyOptional({
    example: 42,
    description: 'Identificador de la reserva calificada',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El identificador de la reserva debe ser un entero' })
  @Min(1, { message: 'El identificador de la reserva debe ser positivo' })
  reservaId?: number;

  @ApiPropertyOptional({
    example: 5,
    minimum: 1,
    maximum: 5,
    description: 'Filtra por número de estrellas',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Las estrellas deben ser un número entero' })
  @Min(1, { message: 'Las estrellas mínimas son 1' })
  @Max(5, { message: 'Las estrellas máximas son 5' })
  estrellas?: number;

  @ApiPropertyOptional({
    example: '2026-11-01',
    description: 'Fecha inicial de REGISTRO de la valoración (YYYY-MM-DD)',
  })
  @IsOptional()
  @IsISO8601(
    { strict: true },
    { message: 'La fecha "desde" debe tener formato YYYY-MM-DD' },
  )
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha "desde" debe tener formato YYYY-MM-DD',
  })
  desde?: string;

  @ApiPropertyOptional({
    example: '2026-11-30',
    description: 'Fecha final de REGISTRO de la valoración (YYYY-MM-DD)',
  })
  @IsOptional()
  @IsISO8601(
    { strict: true },
    { message: 'La fecha "hasta" debe tener formato YYYY-MM-DD' },
  )
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha "hasta" debe tener formato YYYY-MM-DD',
  })
  hasta?: string;

  @ApiPropertyOptional({
    example: 1,
    default: 1,
    description: 'Página solicitada (empieza en 1)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página debe ser un número entero' })
  @Min(1, { message: 'La página debe ser al menos 1' })
  pagina: number = 1;

  @ApiPropertyOptional({
    example: 20,
    default: 20,
    description: 'Resultados por página (1–100)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El tamaño de página debe ser un entero' })
  @Min(1, { message: 'El tamaño de página debe ser al menos 1' })
  @Max(100, { message: 'El tamaño de página no puede superar 100' })
  porPagina: number = 20;

  @ApiPropertyOptional({
    enum: ORDER_BY_CALIFICACIONES,
    default: 'creadoEn',
    description: 'Campo de ordenamiento',
  })
  @IsOptional()
  @IsIn(ORDER_BY_CALIFICACIONES, {
    message: 'El ordenamiento debe ser "creadoEn" o "estrellas"',
  })
  ordenarPor: OrderByCalificaciones = 'creadoEn';

  @ApiPropertyOptional({
    enum: ['asc', 'desc'],
    default: 'desc',
    description: 'Sentido del ordenamiento',
  })
  @IsOptional()
  @IsIn(['asc', 'desc'], {
    message: 'El orden debe ser "asc" o "desc"',
  })
  orden: 'asc' | 'desc' = 'desc';
}

/** Filtro opcional por rango de fechas de las estadísticas. */
export class FiltroEstadisticasDto {
  @ApiPropertyOptional({
    example: '2026-11-01',
    description:
      'Fecha inicial: registro de la valoración y fecha de la cita completada',
  })
  @IsOptional()
  @IsISO8601(
    { strict: true },
    { message: 'La fecha "desde" debe tener formato YYYY-MM-DD' },
  )
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha "desde" debe tener formato YYYY-MM-DD',
  })
  desde?: string;

  @ApiPropertyOptional({
    example: '2026-11-30',
    description:
      'Fecha final: registro de la valoración y fecha de la cita completada',
  })
  @IsOptional()
  @IsISO8601(
    { strict: true },
    { message: 'La fecha "hasta" debe tener formato YYYY-MM-DD' },
  )
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha "hasta" debe tener formato YYYY-MM-DD',
  })
  hasta?: string;
}
