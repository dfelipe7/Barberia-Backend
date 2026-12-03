import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Valoración recién registrada. No expone datos personales del cliente. */
export class CalificacionRegistradaResponseDto {
  @ApiProperty({ example: 7 })
  id!: number;

  @ApiProperty({ example: 42 })
  reservaId!: number;

  @ApiProperty({ example: 5, minimum: 1, maximum: 5 })
  estrellas!: number;

  @ApiPropertyOptional({
    example: 'Excelente atención.',
    nullable: true,
  })
  comentario!: string | null;

  @ApiProperty({ example: '2026-12-03T15:04:05.000Z' })
  creadoEn!: Date;
}

/** Datos mínimos de la reserva que se va a calificar. */
export class ReservaCalificableResumenDto {
  @ApiProperty({ example: '2026-11-20' })
  fecha!: string;

  @ApiProperty({ example: '15:30' })
  horaInicio!: string;

  @ApiProperty({ example: 'Corte clásico' })
  servicio!: string;

  @ApiProperty({ example: 'Carlos Pérez' })
  barbero!: string;

  @ApiProperty({ example: 'Barbería Elite VIP' })
  negocio!: string;
}

/** Resultado de validar un token de invitación. */
export class ValidacionInvitacionResponseDto {
  @ApiProperty({ example: true })
  valido!: boolean;

  @ApiProperty({ type: ReservaCalificableResumenDto })
  reserva!: ReservaCalificableResumenDto;

  @ApiProperty({ example: '2027-01-02T15:04:05.000Z' })
  expiraEn!: Date;

  @ApiProperty({ example: 5 })
  estrellasMaximas!: number;
}

class ClienteCalificacionDto {
  @ApiProperty({ example: 12 })
  id!: number;

  @ApiProperty({ example: 'Ana' })
  nombre!: string;

  @ApiProperty({ example: 'Gómez', nullable: true })
  apellido!: string | null;
}

class BarberoCalificacionDto {
  @ApiProperty({ example: 3 })
  id!: number;

  @ApiProperty({ example: 'Carlos' })
  nombre!: string;

  @ApiProperty({ example: 'Pérez', nullable: true })
  apellido!: string | null;
}

class ServicioCalificacionDto {
  @ApiProperty({ example: 2 })
  id!: number;

  @ApiProperty({ example: 'Corte clásico' })
  nombre!: string;
}

class ReservaCalificadaDto {
  @ApiProperty({ example: '2026-11-20' })
  fecha!: string;

  @ApiProperty({ example: '15:30' })
  horaInicio!: string;
}

/** Valoración expuesta en el listado administrativo. */
export class CalificacionAdminResponseDto {
  @ApiProperty({ example: 7 })
  id!: number;

  @ApiProperty({ example: 42 })
  reservaId!: number;

  @ApiProperty({ example: 5, minimum: 1, maximum: 5 })
  estrellas!: number;

  @ApiPropertyOptional({
    example: 'Excelente atención.',
    nullable: true,
  })
  comentario!: string | null;

  @ApiProperty({ example: '2026-12-03T15:04:05.000Z' })
  creadoEn!: Date;

  @ApiProperty({ type: ClienteCalificacionDto })
  cliente!: ClienteCalificacionDto;

  @ApiProperty({ type: BarberoCalificacionDto })
  barbero!: BarberoCalificacionDto;

  @ApiProperty({ type: ServicioCalificacionDto })
  servicio!: ServicioCalificacionDto;

  @ApiProperty({ type: ReservaCalificadaDto })
  reserva!: ReservaCalificadaDto;
}

/** Metadatos de paginación. */
export class PaginacionResponseDto {
  @ApiProperty({ example: 1 })
  pagina!: number;

  @ApiProperty({ example: 20 })
  porPagina!: number;

  @ApiProperty({ example: 137 })
  total!: number;

  @ApiProperty({ example: 7 })
  totalPaginas!: number;
}

/** Página de valoraciones. */
export class ListadoCalificacionesResponseDto {
  @ApiProperty({ type: [CalificacionAdminResponseDto] })
  datos!: CalificacionAdminResponseDto[];

  @ApiProperty({ type: PaginacionResponseDto })
  paginacion!: PaginacionResponseDto;
}
