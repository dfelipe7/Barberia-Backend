import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';

/** Filtro de fechas ya validado en la frontera HTTP (YYYY-MM-DD). */
export interface FiltroReportes {
  desde?: string;
  hasta?: string;
  barberoId?: number;
}

export interface GrupoIngreso {
  barberoId: number;
  ingresos: Prisma.Decimal | null;
  reservas: number;
}

export interface BarberoReporte {
  id: number;
  porcentajeComision: Prisma.Decimal;
  usuario: { nombre: string; apellido: string | null };
}

export interface ReservaReporte {
  id: number;
  date: Date;
  startTime: string;
  precioReservado: Prisma.Decimal | null;
  porcentajeComisionReserva: Prisma.Decimal | null;
  barberoId: number;
  servicio: { nombre: string };
  barbero: {
    porcentajeComision: Prisma.Decimal;
    usuario: { nombre: string; apellido: string | null };
  };
  pagoComision: { monto: Prisma.Decimal; pagadoEn: Date } | null;
}

export interface PagoComisionRegistro {
  reservaId: number;
  barberoId: number;
  monto: Prisma.Decimal;
  pagadoEn: Date;
}

/** Redondeo monetario compartido por los reportes y el registro de pagos. */
export function redondearDos(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

function esConflictoUnico(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

/**
 * Acceso de solo lectura a los reportes financieros (HE-09), salvo el alta de
 * pagos de comisión. Todo va acotado al negocio del contexto; la escritura se
 * protege además con el índice único `(negocioId, reservaId)`.
 */
@Injectable()
export class ReportesRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aislamiento: NegocioAislamientoService,
  ) {}

  private whereCompletadas(
    filtro: FiltroReportes,
  ): Prisma.ReservationWhereInput {
    const where: Prisma.ReservationWhereInput = {
      status: ReservationStatus.COMPLETED,
      ...(filtro.barberoId !== undefined
        ? { barberoId: filtro.barberoId }
        : {}),
    };

    if (filtro.desde || filtro.hasta) {
      const date: Prisma.DateTimeFilter = {};
      if (filtro.desde) {
        date.gte = new Date(`${filtro.desde}T00:00:00.000Z`);
      }
      if (filtro.hasta) {
        date.lte = new Date(`${filtro.hasta}T00:00:00.000Z`);
      }
      where.date = date;
    }

    return this.aislamiento.filtroLectura(where);
  }

  /** Ingresos agrupados por barbero; evita traer todas las filas a memoria. */
  async listarIngresos(filtro: FiltroReportes): Promise<{
    grupos: GrupoIngreso[];
    barberos: BarberoReporte[];
  }> {
    const where = this.whereCompletadas(filtro);
    const grupos = await this.prisma.reservation.groupBy({
      by: ['barberoId'],
      where,
      _sum: { precioReservado: true },
      _count: { _all: true },
    });

    const barberos = await this.prisma.barbero.findMany({
      where: this.aislamiento.filtroLectura({
        id: { in: grupos.map((grupo) => grupo.barberoId) },
      }),
      select: {
        id: true,
        porcentajeComision: true,
        usuario: { select: { nombre: true, apellido: true } },
      },
    });

    return {
      grupos: grupos.map((grupo) => ({
        barberoId: grupo.barberoId,
        ingresos: grupo._sum.precioReservado,
        reservas: grupo._count._all,
      })),
      barberos,
    };
  }

  /** Detalle de reservas completadas; `limite` solo aplica al listado HU-04. */
  async listarReservasCompletadas(
    filtro: FiltroReportes,
    limite?: number,
  ): Promise<ReservaReporte[]> {
    return this.prisma.reservation.findMany({
      where: this.whereCompletadas(filtro),
      select: {
        id: true,
        date: true,
        startTime: true,
        precioReservado: true,
        porcentajeComisionReserva: true,
        barberoId: true,
        servicio: { select: { nombre: true } },
        barbero: {
          select: {
            porcentajeComision: true,
            usuario: { select: { nombre: true, apellido: true } },
          },
        },
        pagoComision: { select: { monto: true, pagadoEn: true } },
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      ...(limite !== undefined ? { take: limite } : {}),
    });
  }

  /** Perfil de barbero del usuario autenticado, para HU-04. */
  async obtenerBarberoIdPorUsuario(usuarioId: number): Promise<number | null> {
    const barbero = await this.prisma.barbero.findFirst({
      where: this.aislamiento.filtroLectura({ usuarioId }),
      select: { id: true },
    });

    return barbero?.id ?? null;
  }

  /**
   * Registra el pago de una comisión. La reserva debe ser COMPLETADA y pertenecer
   * al negocio activo. Un reintento devuelve 409, nunca duplica el pago.
   */
  async registrarPago(reservaId: number): Promise<PagoComisionRegistro> {
    const reserva = await this.prisma.reservation.findFirst({
      where: this.aislamiento.filtroLectura({ id: reservaId }),
      select: {
        id: true,
        status: true,
        barberoId: true,
        precioReservado: true,
        porcentajeComisionReserva: true,
        barbero: { select: { porcentajeComision: true } },
      },
    });

    if (!reserva) {
      throw new NotFoundException('La reserva no existe en este negocio');
    }
    if (reserva.status !== ReservationStatus.COMPLETED) {
      throw new ConflictException(
        'Solo se puede pagar la comisión de una reserva completada',
      );
    }

    const porcentaje =
      reserva.porcentajeComisionReserva ?? reserva.barbero.porcentajeComision;
    const monto = redondearDos(
      (Number(reserva.precioReservado ?? 0) * Number(porcentaje)) / 100,
    );

    try {
      return await this.prisma.pagoComision.create({
        data: {
          negocioId: this.aislamiento.negocioIdRequerido(),
          reservaId,
          barberoId: reserva.barberoId,
          monto,
        },
        select: {
          reservaId: true,
          barberoId: true,
          monto: true,
          pagadoEn: true,
        },
      });
    } catch (error) {
      if (esConflictoUnico(error)) {
        throw new ConflictException(
          'La comisión de esta reserva ya fue pagada',
        );
      }
      throw error;
    }
  }
}
