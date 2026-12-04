import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';
import type {
  FiltroCalificacionesDto,
  FiltroEstadisticasDto,
} from '../dto/dto-peticion/filtro-calificaciones.dto';

/** Mensaje de conflicto para una reserva ya calificada. */
export const MENSAJE_YA_CALIFICADA = 'La reserva ya fue calificada';

/** Mensaje de conflicto para un token ya utilizado o vencido. */
export const MENSAJE_TOKEN_NO_DISPONIBLE =
  'El enlace de calificación ya fue utilizado o expiró';

/** Valoración tal como se persiste. */
export interface CalificacionRegistro {
  id: number;
  reservaId: number;
  clienteId: number;
  barberoId: number;
  servicioId: number;
  estrellas: number;
  comentario: string | null;
  creadoEn: Date;
}

/** Valoración con los datos necesarios para el listado administrativo. */
export interface CalificacionDetalle extends CalificacionRegistro {
  cliente: { id: number; nombre: string; apellido: string | null };
  barbero: { id: number; nombre: string; apellido: string | null };
  servicio: { id: number; nombre: string };
  reserva: { date: Date; startTime: string };
}

/** Reserva con los datos mínimos para validar y calificar. */
export interface ReservaCalificable {
  id: number;
  clienteId: number;
  barberoId: number;
  servicioId: number;
  status: ReservationStatus;
  date: Date;
  startTime: string;
  cliente: {
    nombre: string;
    apellido: string | null;
    email: string | null;
    telefono?: string | null;
  };
  servicio: { nombre: string };
  barbero: { usuario: { nombre: string; apellido: string | null } };
  negocio: { nombre: string; slug: string };
}

/** Token de calificación persistido (siempre como hash). */
export interface TokenCalificacionRegistro {
  id: number;
  reservaId: number;
  tokenHash: string;
  expiraEn: Date;
  usadoEn: Date | null;
  enviadaEn: Date | null;
}

/** Fila agregada por número de estrellas. */
export interface GrupoEstrellas {
  estrellas: number;
  total: number;
}

/** Fila agregada por una dimensión (barbero o servicio) y estrellas. */
export interface GrupoDimensionEstrellas {
  clave: number;
  estrellas: number;
  total: number;
}

/** Datos para insertar una valoración. */
export interface DatosNuevaCalificacion {
  reservaId: number;
  clienteId: number;
  barberoId: number;
  servicioId: number;
  estrellas: number;
  comentario: string | null;
}

const SELECCION_CALIFICACION = {
  id: true,
  reservaId: true,
  clienteId: true,
  barberoId: true,
  servicioId: true,
  estrellas: true,
  comentario: true,
  creadoEn: true,
} as const;

const SELECCION_CALIFICACION_DETALLE = {
  ...SELECCION_CALIFICACION,
  cliente: { select: { nombre: true, apellido: true } },
  barbero: {
    select: { usuario: { select: { nombre: true, apellido: true } } },
  },
  servicio: { select: { nombre: true } },
  reserva: { select: { date: true, startTime: true } },
} as const;

const SELECCION_RESERVA_CALIFICABLE = {
  id: true,
  clienteId: true,
  barberoId: true,
  servicioId: true,
  status: true,
  date: true,
  startTime: true,
  cliente: {
    select: { nombre: true, apellido: true, email: true, telefono: true },
  },
  servicio: { select: { nombre: true } },
  barbero: {
    select: { usuario: { select: { nombre: true, apellido: true } } },
  },
  negocio: { select: { nombre: true, slug: true } },
} as const;

const SELECCION_TOKEN = {
  id: true,
  reservaId: true,
  tokenHash: true,
  expiraEn: true,
  usadoEn: true,
  enviadaEn: true,
} as const;

function esConflictoUnico(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

/**
 * Persistencia de calificaciones e invitaciones.
 *
 * Todas las consultas se acotan al negocio del contexto (`NegocioAislamiento`)
 * y la escritura se protege además con los índices únicos de base de datos.
 * No contiene reglas de negocio: viven en `CalificacionesService` y en
 * `InvitacionCalificacionService`.
 */
@Injectable()
export class CalificacionesRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aislamiento: NegocioAislamientoService,
  ) {}

  // -------------------------------------------------------------------------
  // Invitaciones
  // -------------------------------------------------------------------------

  async obtenerTokenPorHash(
    tokenHash: string,
  ): Promise<TokenCalificacionRegistro | null> {
    return this.prisma.tokenCalificacion.findFirst({
      where: this.aislamiento.filtroLectura({ tokenHash }),
      select: SELECCION_TOKEN,
    });
  }

  async obtenerTokenPorReserva(
    reservaId: number,
  ): Promise<TokenCalificacionRegistro | null> {
    return this.prisma.tokenCalificacion.findFirst({
      where: this.aislamiento.filtroLectura({ reservaId }),
      select: SELECCION_TOKEN,
    });
  }

  async crearToken(datos: {
    reservaId: number;
    tokenHash: string;
    expiraEn: Date;
  }): Promise<TokenCalificacionRegistro> {
    return this.prisma.tokenCalificacion.create({
      data: {
        negocioId: this.aislamiento.negocioIdRequerido(),
        reservaId: datos.reservaId,
        tokenHash: datos.tokenHash,
        expiraEn: datos.expiraEn,
      },
      select: SELECCION_TOKEN,
    });
  }

  /**
   * Sustituye el token de una invitación que aún no se envió. Deja el enlace
   * anterior inválido y reinicia el estado de envío.
   */
  async rotarToken(
    id: number,
    tokenHash: string,
    expiraEn: Date,
  ): Promise<TokenCalificacionRegistro> {
    return this.prisma.tokenCalificacion.update({
      where: this.aislamiento.filtroEscritura({ id }),
      data: { tokenHash, expiraEn, usadoEn: null, enviadaEn: null },
      select: SELECCION_TOKEN,
    });
  }

  async marcarInvitacionEnviada(id: number, fecha: Date): Promise<void> {
    await this.prisma.tokenCalificacion.update({
      where: this.aislamiento.filtroEscritura({ id }),
      data: { enviadaEn: fecha },
      select: { id: true },
    });
  }

  // -------------------------------------------------------------------------
  // Reservas y valoraciones
  // -------------------------------------------------------------------------

  async obtenerReservaParaCalificar(
    reservaId: number,
  ): Promise<ReservaCalificable | null> {
    return this.prisma.reservation.findFirst({
      where: this.aislamiento.filtroLectura({ id: reservaId }),
      select: SELECCION_RESERVA_CALIFICABLE,
    });
  }

  async existeCalificacionDeReserva(reservaId: number): Promise<boolean> {
    const fila = await this.prisma.calificacionServicio.findFirst({
      where: this.aislamiento.filtroLectura({ reservaId }),
      select: { id: true },
    });

    return fila !== null;
  }

  /**
   * Registra la valoración y, si se recibió un token, lo invalida en la MISMA
   * transacción. El índice único `(negocioId, reservaId)` es la última barrera
   * ante dos peticiones concurrentes.
   */
  async registrar(
    datos: DatosNuevaCalificacion,
    tokenId?: number,
  ): Promise<CalificacionRegistro> {
    const negocioId = this.aislamiento.negocioIdRequerido();
    const ahora = new Date();

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (tokenId !== undefined) {
          const utilizado = await tx.tokenCalificacion.updateMany({
            where: {
              id: tokenId,
              negocioId,
              usadoEn: null,
              expiraEn: { gt: ahora },
            },
            data: { usadoEn: ahora },
          });

          if (utilizado.count !== 1) {
            throw new ConflictException(MENSAJE_TOKEN_NO_DISPONIBLE);
          }
        }

        return tx.calificacionServicio.create({
          data: {
            negocioId,
            reservaId: datos.reservaId,
            clienteId: datos.clienteId,
            barberoId: datos.barberoId,
            servicioId: datos.servicioId,
            estrellas: datos.estrellas,
            comentario: datos.comentario,
          },
          select: SELECCION_CALIFICACION,
        });
      });
    } catch (error) {
      if (esConflictoUnico(error)) {
        throw new ConflictException(MENSAJE_YA_CALIFICADA);
      }
      throw error;
    }
  }

  async listar(filtro: FiltroCalificacionesDto): Promise<{
    datos: CalificacionDetalle[];
    total: number;
  }> {
    const where = this.whereCalificaciones(filtro);
    const orderBy = [
      { [filtro.ordenarPor]: filtro.orden },
      { id: filtro.orden },
    ] as Prisma.CalificacionServicioOrderByWithRelationInput[];

    const [filas, total] = await Promise.all([
      this.prisma.calificacionServicio.findMany({
        where,
        select: SELECCION_CALIFICACION_DETALLE,
        orderBy,
        skip: (filtro.pagina - 1) * filtro.porPagina,
        take: filtro.porPagina,
      }),
      this.prisma.calificacionServicio.count({ where }),
    ]);

    return {
      datos: filas.map((fila) => this.mapearDetalle(fila)),
      total,
    };
  }

  async obtenerPorId(id: number): Promise<CalificacionDetalle | null> {
    const fila = await this.prisma.calificacionServicio.findFirst({
      where: this.aislamiento.filtroLectura({ id }),
      select: SELECCION_CALIFICACION_DETALLE,
    });

    return fila ? this.mapearDetalle(fila) : null;
  }

  // -------------------------------------------------------------------------
  // Estadísticas
  // -------------------------------------------------------------------------

  /** Promedio/total/distribución y participación sobre reservas completadas. */
  async obtenerEstadisticasGenerales(filtro: FiltroEstadisticasDto): Promise<{
    filas: GrupoEstrellas[];
    totalValoraciones: number;
    reservasCalificadas: number;
    reservasPendientes: number;
  }> {
    const whereCalificaciones = this.whereRangoCalificaciones(filtro);
    const whereCompletadas = this.whereReservasCompletadas(filtro);

    const [filas, totalValoraciones, reservasCalificadas, reservasPendientes] =
      await Promise.all([
        this.prisma.calificacionServicio.groupBy({
          by: ['estrellas'],
          where: whereCalificaciones,
          _count: { _all: true },
          orderBy: { estrellas: 'asc' },
        }),
        this.prisma.calificacionServicio.count({ where: whereCalificaciones }),
        this.prisma.reservation.count({
          where: { ...whereCompletadas, calificacion: { isNot: null } },
        }),
        this.prisma.reservation.count({
          where: { ...whereCompletadas, calificacion: { is: null } },
        }),
      ]);

    return {
      filas: filas.map((fila) => ({
        estrellas: fila.estrellas,
        total: fila._count._all,
      })),
      totalValoraciones,
      reservasCalificadas,
      reservasPendientes,
    };
  }

  /** Agregación por barbero (una sola consulta + nombres, sin N+1). */
  async obtenerGruposPorBarbero(filtro: FiltroEstadisticasDto): Promise<{
    filas: GrupoDimensionEstrellas[];
    barberos: {
      id: number;
      usuario: { nombre: string; apellido: string | null };
    }[];
  }> {
    const filas = await this.prisma.calificacionServicio.groupBy({
      by: ['barberoId', 'estrellas'],
      where: this.whereRangoCalificaciones(filtro),
      _count: { _all: true },
    });

    if (filas.length === 0) {
      return { filas: [], barberos: [] };
    }

    const barberos = await this.prisma.barbero.findMany({
      where: this.aislamiento.filtroLectura({
        id: { in: [...new Set(filas.map((fila) => fila.barberoId))] },
      }),
      select: {
        id: true,
        usuario: { select: { nombre: true, apellido: true } },
      },
    });

    return {
      filas: filas.map((fila) => ({
        clave: fila.barberoId,
        estrellas: fila.estrellas,
        total: fila._count._all,
      })),
      barberos,
    };
  }

  /** Agregación por servicio (una sola consulta + nombres, sin N+1). */
  async obtenerGruposPorServicio(filtro: FiltroEstadisticasDto): Promise<{
    filas: GrupoDimensionEstrellas[];
    servicios: { id: number; nombre: string }[];
  }> {
    const filas = await this.prisma.calificacionServicio.groupBy({
      by: ['servicioId', 'estrellas'],
      where: this.whereRangoCalificaciones(filtro),
      _count: { _all: true },
    });

    if (filas.length === 0) {
      return { filas: [], servicios: [] };
    }

    const servicios = await this.prisma.servicio.findMany({
      where: this.aislamiento.filtroLectura({
        id: { in: [...new Set(filas.map((fila) => fila.servicioId))] },
      }),
      select: { id: true, nombre: true },
    });

    return {
      filas: filas.map((fila) => ({
        clave: fila.servicioId,
        estrellas: fila.estrellas,
        total: fila._count._all,
      })),
      servicios,
    };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private whereCalificaciones(
    filtro: FiltroCalificacionesDto,
  ): Prisma.CalificacionServicioWhereInput {
    const where: Prisma.CalificacionServicioWhereInput = {};

    if (filtro.barberoId !== undefined) {
      where.barberoId = filtro.barberoId;
    }
    if (filtro.servicioId !== undefined) {
      where.servicioId = filtro.servicioId;
    }
    if (filtro.reservaId !== undefined) {
      where.reservaId = filtro.reservaId;
    }
    if (filtro.estrellas !== undefined) {
      where.estrellas = filtro.estrellas;
    }

    const rango = this.rangoFechas(filtro, true);
    if (rango) {
      where.creadoEn = rango;
    }

    return this.aislamiento.filtroLectura(where);
  }

  private whereRangoCalificaciones(
    filtro: FiltroEstadisticasDto,
  ): Prisma.CalificacionServicioWhereInput {
    const where: Prisma.CalificacionServicioWhereInput = {};
    const rango = this.rangoFechas(filtro, true);
    if (rango) {
      where.creadoEn = rango;
    }

    return this.aislamiento.filtroLectura(where);
  }

  private whereReservasCompletadas(
    filtro: FiltroEstadisticasDto,
  ): Prisma.ReservationWhereInput {
    const where: Prisma.ReservationWhereInput = {
      status: ReservationStatus.COMPLETED,
    };
    const rango = this.rangoFechas(filtro, false);
    if (rango) {
      where.date = rango;
    }

    return this.aislamiento.filtroLectura(where);
  }

  /**
   * Rango UTC inclusivo. Para `creadoEn` (DATETIME) el fin es 23:59:59.999;
   * para `date` (DATE, medianoche) basta el inicio del día.
   */
  private rangoFechas(
    filtro: FiltroEstadisticasDto | FiltroCalificacionesDto,
    finDelDia: boolean,
  ): Prisma.DateTimeFilter | undefined {
    if (!filtro.desde && !filtro.hasta) {
      return undefined;
    }

    const rango: Prisma.DateTimeFilter = {};
    if (filtro.desde) {
      rango.gte = new Date(`${filtro.desde}T00:00:00.000Z`);
    }
    if (filtro.hasta) {
      rango.lte = new Date(
        `${filtro.hasta}T${finDelDia ? '23:59:59.999' : '00:00:00.000'}Z`,
      );
    }

    return rango;
  }

  private mapearDetalle(
    fila: Prisma.CalificacionServicioGetPayload<{
      select: typeof SELECCION_CALIFICACION_DETALLE;
    }>,
  ): CalificacionDetalle {
    return {
      id: fila.id,
      reservaId: fila.reservaId,
      clienteId: fila.clienteId,
      barberoId: fila.barberoId,
      servicioId: fila.servicioId,
      estrellas: fila.estrellas,
      comentario: fila.comentario,
      creadoEn: fila.creadoEn,
      cliente: {
        id: fila.clienteId,
        nombre: fila.cliente.nombre,
        apellido: fila.cliente.apellido,
      },
      barbero: {
        id: fila.barberoId,
        nombre: fila.barbero.usuario.nombre,
        apellido: fila.barbero.usuario.apellido,
      },
      servicio: { id: fila.servicioId, nombre: fila.servicio.nombre },
      reserva: { date: fila.reserva.date, startTime: fila.reserva.startTime },
    };
  }
}
