import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/** Filtros compartidos por los reportes financieros (HE-09). */
export class FiltroReportesDto {
  @ApiPropertyOptional({
    example: '2026-11-01',
    description: 'Fecha inicial de la cita (YYYY-MM-DD, inclusive)',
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
    description: 'Fecha final de la cita (YYYY-MM-DD, inclusive)',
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
    example: 3,
    description:
      'Identificador del barbero. Solo administradores pueden filtrar por otro barbero.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El identificador del barbero debe ser un número entero' })
  @Min(1, { message: 'El identificador del barbero debe ser positivo' })
  barberoId?: number;
}

/** Filtro del listado de servicios completados (HE-09-HU-04). */
export class FiltroServiciosDto extends FiltroReportesDto {
  @ApiPropertyOptional({
    example: 50,
    description: 'Máximo de filas devueltas (1–200, por defecto 50)',
    default: 50,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El límite debe ser un número entero' })
  @Min(1, { message: 'El límite debe ser al menos 1' })
  @Max(200, { message: 'El límite no puede superar 200' })
  limite?: number;
}
