import { ApiProperty } from '@nestjs/swagger';
import { EstadoRecompensa } from '../../../../generated/prisma/enums';

/** Ciclo activo de la tarjeta del cliente. */
export class TarjetaActualDto {
  @ApiProperty({ example: 1, description: 'Identificador de la tarjeta' })
  id: number;

  @ApiProperty({
    example: 1,
    description: 'Número de ciclo (1 = primera tarjeta)',
  })
  ciclo: number;

  @ApiProperty({ example: 4, description: 'Insignias acumuladas en el ciclo' })
  insignias: number;

  @ApiProperty({
    example: 6,
    description: 'Insignias que faltan para completarla',
  })
  faltan: number;
}

/** Ciclo ya completado, conservado como historial. */
export class TarjetaCompletadaDto {
  @ApiProperty({ example: 1 })
  ciclo: number;

  @ApiProperty({ example: 10 })
  insignias: number;

  @ApiProperty({
    example: '2026-11-20T20:00:00.000Z',
    nullable: true,
    description: 'Instante en que se completó la tarjeta',
  })
  completadaEn: Date | null;
}

/** Hito de premio configurado para una posición específica de la tarjeta. */
export class HitoFidelizacionDto {
  @ApiProperty({ example: 3, description: 'Posición del sello (1..meta)' })
  posicion: number;

  @ApiProperty({ example: 'Bebida gratis' })
  descripcion: string;
}

/** Recompensa emitida al alcanzar un hito o completar una tarjeta. */
export class RecompensaTarjetaDto {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: 1 })
  ciclo: number;

  @ApiProperty({ example: 10 })
  posicion: number;

  @ApiProperty({ example: 'Corte gratis' })
  descripcion: string;

  @ApiProperty({ enum: EstadoRecompensa, example: EstadoRecompensa.DISPONIBLE })
  estado: EstadoRecompensa;

  @ApiProperty({ example: '2026-11-20T20:00:00.000Z' })
  emitidaEn: Date;

  @ApiProperty({ example: null, nullable: true })
  canjeadaEn: Date | null;
}

/** Progreso de fidelización del cliente autenticado (HE-11-HU-03/HU-04). */
export class TarjetaFidelizacionResponseDto {
  @ApiProperty({ example: 7 })
  clienteId: number;

  @ApiProperty({ example: 1 })
  negocioId: number;

  @ApiProperty({ example: 10, description: 'Insignias necesarias por tarjeta' })
  meta: number;

  @ApiProperty({ type: [HitoFidelizacionDto] })
  hitos: HitoFidelizacionDto[];

  @ApiProperty({ type: TarjetaActualDto })
  tarjetaActual: TarjetaActualDto;

  @ApiProperty({ type: [TarjetaCompletadaDto] })
  tarjetasCompletadas: TarjetaCompletadaDto[];

  @ApiProperty({ type: [RecompensaTarjetaDto] })
  recompensas: RecompensaTarjetaDto[];
}
