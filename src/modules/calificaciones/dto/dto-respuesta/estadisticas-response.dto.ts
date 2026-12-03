import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Conteo de valoraciones por número de estrellas. */
export class DistribucionEstrellasDto {
  @ApiProperty({ example: 3 })
  estrellas1!: number;

  @ApiProperty({ example: 1 })
  estrellas2!: number;

  @ApiProperty({ example: 4 })
  estrellas3!: number;

  @ApiProperty({ example: 10 })
  estrellas4!: number;

  @ApiProperty({ example: 32 })
  estrellas5!: number;
}

/** Estadísticas generales de la barbería. */
export class EstadisticasGeneralesResponseDto {
  @ApiPropertyOptional({
    example: 4.62,
    nullable: true,
    description: 'Promedio de estrellas; null si no hay valoraciones',
  })
  promedio!: number | null;

  @ApiProperty({ example: 50 })
  totalValoraciones!: number;

  @ApiProperty({ type: DistribucionEstrellasDto })
  distribucion!: DistribucionEstrellasDto;

  @ApiProperty({ example: 120 })
  reservasCompletadas!: number;

  @ApiProperty({ example: 50 })
  reservasCalificadas!: number;

  @ApiProperty({ example: 70 })
  reservasPendientes!: number;

  @ApiProperty({
    example: 41.67,
    description: 'Porcentaje de reservas completadas que fueron calificadas',
  })
  participacionClientes!: number;
}

/** Estadística agregada de un profesional. */
export class EstadisticaBarberoResponseDto {
  @ApiProperty({ example: 3 })
  barberoId!: number;

  @ApiProperty({ example: 'Carlos' })
  nombre!: string;

  @ApiProperty({ example: 'Pérez', nullable: true })
  apellido!: string | null;

  @ApiPropertyOptional({ example: 4.75, nullable: true })
  promedio!: number | null;

  @ApiProperty({ example: 12 })
  totalValoraciones!: number;

  @ApiProperty({ type: DistribucionEstrellasDto })
  distribucion!: DistribucionEstrellasDto;
}

/** Estadísticas agrupadas por profesional. */
export class EstadisticasBarberosResponseDto {
  @ApiProperty({ type: [EstadisticaBarberoResponseDto] })
  datos!: EstadisticaBarberoResponseDto[];
}

/** Estadística agregada de un servicio. */
export class EstadisticaServicioResponseDto {
  @ApiProperty({ example: 2 })
  servicioId!: number;

  @ApiProperty({ example: 'Corte clásico' })
  nombre!: string;

  @ApiPropertyOptional({ example: 4.5, nullable: true })
  promedio!: number | null;

  @ApiProperty({ example: 20 })
  totalValoraciones!: number;

  @ApiProperty({ type: DistribucionEstrellasDto })
  distribucion!: DistribucionEstrellasDto;
}

/** Estadísticas agrupadas por servicio. */
export class EstadisticasServiciosResponseDto {
  @ApiProperty({ type: [EstadisticaServicioResponseDto] })
  datos!: EstadisticaServicioResponseDto[];
}
