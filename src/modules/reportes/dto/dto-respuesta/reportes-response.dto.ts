import { ApiProperty } from '@nestjs/swagger';

export class IngresoBarberoDto {
  @ApiProperty({ example: 3 })
  barberoId: number;

  @ApiProperty({ example: 'Carlos Gómez' })
  nombre: string;

  @ApiProperty({ example: 500000, description: 'Ingresos del barbero (COP)' })
  ingresos: number;

  @ApiProperty({ example: 10 })
  reservas: number;
}

export class IngresosResponseDto {
  @ApiProperty({ example: 'COP' })
  moneda: string;

  @ApiProperty({ example: '2026-11-01', nullable: true })
  desde: string | null;

  @ApiProperty({ example: '2026-11-30', nullable: true })
  hasta: string | null;

  @ApiProperty({ example: 500000 })
  totalIngresos: number;

  @ApiProperty({ example: 10 })
  totalReservas: number;

  @ApiProperty({ type: [IngresoBarberoDto] })
  porBarbero: IngresoBarberoDto[];
}

export class ServicioCompletadoDto {
  @ApiProperty({ example: 42 })
  reservaId: number;

  @ApiProperty({ example: '2026-11-20T00:00:00.000Z' })
  fecha: Date;

  @ApiProperty({ example: '14:00' })
  horaInicio: string;

  @ApiProperty({ example: 'Corte de cabello' })
  servicio: string;

  @ApiProperty({ example: 3 })
  barberoId: number;

  @ApiProperty({ example: 'Carlos Gómez' })
  barbero: string;

  @ApiProperty({ example: 50000 })
  precio: number;

  @ApiProperty({ enum: ['PAGADA', 'PENDIENTE'], example: 'PENDIENTE' })
  estadoComision: 'PAGADA' | 'PENDIENTE';
}

export class ServiciosResponseDto {
  @ApiProperty({ example: 'COP' })
  moneda: string;

  @ApiProperty({ example: 50 })
  limite: number;

  @ApiProperty({ example: 12 })
  total: number;

  @ApiProperty({ type: [ServicioCompletadoDto] })
  servicios: ServicioCompletadoDto[];
}

export class ComisionBarberoDto {
  @ApiProperty({ example: 3 })
  barberoId: number;

  @ApiProperty({ example: 'Carlos Gómez' })
  nombre: string;

  @ApiProperty({
    example: 40,
    description: 'Porcentaje aplicado a las reservas',
  })
  porcentaje: number;

  @ApiProperty({ example: 500000 })
  ingresos: number;

  @ApiProperty({ example: 200000 })
  comision: number;

  @ApiProperty({ example: 120000 })
  pagado: number;

  @ApiProperty({ example: 80000 })
  pendiente: number;

  @ApiProperty({ example: 10 })
  reservas: number;
}

export class ComisionPendienteDto {
  @ApiProperty({ example: 42 })
  reservaId: number;

  @ApiProperty({ example: '2026-11-20T00:00:00.000Z' })
  fecha: Date;

  @ApiProperty({ example: 3 })
  barberoId: number;

  @ApiProperty({ example: 'Carlos Gómez' })
  barbero: string;

  @ApiProperty({ example: 20000 })
  monto: number;
}

export class ComisionesResponseDto {
  @ApiProperty({ example: 'COP' })
  moneda: string;

  @ApiProperty({ example: '2026-11-01', nullable: true })
  desde: string | null;

  @ApiProperty({ example: '2026-11-30', nullable: true })
  hasta: string | null;

  @ApiProperty({ example: 500000 })
  totalIngresos: number;

  @ApiProperty({ example: 200000 })
  totalComisiones: number;

  @ApiProperty({
    example: 300000,
    description: 'Ingresos menos comisiones devengadas',
  })
  cajaNeta: number;

  @ApiProperty({ example: 120000 })
  totalPagado: number;

  @ApiProperty({ example: 80000 })
  totalPendiente: number;

  @ApiProperty({ type: [ComisionBarberoDto] })
  porBarbero: ComisionBarberoDto[];

  @ApiProperty({ type: [ComisionPendienteDto] })
  pendientes: ComisionPendienteDto[];
}

export class PagoComisionResponseDto {
  @ApiProperty({ example: 42 })
  reservaId: number;

  @ApiProperty({ example: 3 })
  barberoId: number;

  @ApiProperty({ example: 20000 })
  monto: number;

  @ApiProperty({ example: '2026-11-29T20:00:00.000Z' })
  pagadoEn: Date;
}
