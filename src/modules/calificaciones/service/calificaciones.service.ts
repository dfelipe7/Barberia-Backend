import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CalificacionAdminResponseDto,
  CalificacionRegistradaResponseDto,
  ListadoCalificacionesResponseDto,
  ValidacionInvitacionResponseDto,
} from '../dto/dto-respuesta/calificacion-response.dto';
import {
  EstadisticaBarberoResponseDto,
  EstadisticaServicioResponseDto,
  EstadisticasBarberosResponseDto,
  EstadisticasGeneralesResponseDto,
  EstadisticasServiciosResponseDto,
} from '../dto/dto-respuesta/estadisticas-response.dto';
import type {
  FiltroCalificacionesDto,
  FiltroEstadisticasDto,
} from '../dto/dto-peticion/filtro-calificaciones.dto';
import type { RegistrarCalificacionDto } from '../dto/dto-peticion/registrar-calificacion.dto';
import {
  CalificacionesRepository,
  MENSAJE_TOKEN_NO_DISPONIBLE,
  MENSAJE_YA_CALIFICADA,
  type CalificacionDetalle,
  type GrupoDimensionEstrellas,
  type GrupoEstrellas,
  type ReservaCalificable,
  type TokenCalificacionRegistro,
} from '../repository/calificaciones.repository';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import { CalificacionTokenService } from './calificacion-token.service';

/** El enlace no existe, venció o no corresponde a este negocio. */
export const MENSAJE_INVITACION_INVALIDA =
  'El enlace de calificación no es válido o expiró';

/** La reserva todavía no puede calificarse. */
export const MENSAJE_RESERVA_NO_COMPLETADA =
  'Solo se pueden calificar reservas completadas';

/** Valoración solicitada que no pertenece al negocio activo. */
export const MENSAJE_CALIFICACION_NO_ENCONTRADA =
  'La calificación solicitada no existe';

/** El rango de fechas recibido no es coherente. */
export const MENSAJE_RANGO_INVALIDO =
  'La fecha "desde" no puede ser posterior a la fecha "hasta"';

function redondearDos(valor: number): number {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

function fechaIso(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

function nombreCompleto(usuario: {
  nombre: string;
  apellido: string | null;
}): string {
  return `${usuario.nombre} ${usuario.apellido ?? ''}`.trim();
}

function distribucionVacia(): {
  estrellas1: number;
  estrellas2: number;
  estrellas3: number;
  estrellas4: number;
  estrellas5: number;
} {
  return {
    estrellas1: 0,
    estrellas2: 0,
    estrellas3: 0,
    estrellas4: 0,
    estrellas5: 0,
  };
}

function aplicarDistribucion(
  destino: ReturnType<typeof distribucionVacia>,
  filas: GrupoEstrellas[],
): void {
  for (const fila of filas) {
    if (fila.estrellas >= 1 && fila.estrellas <= 5) {
      destino[
        `estrellas${fila.estrellas}` as keyof ReturnType<
          typeof distribucionVacia
        >
      ] = fila.total;
    }
  }
}

function promedioDe(filas: GrupoEstrellas[]): number | null {
  let suma = 0;
  let total = 0;

  for (const fila of filas) {
    suma += fila.estrellas * fila.total;
    total += fila.total;
  }

  return total === 0 ? null : redondearDos(suma / total);
}

/**
 * Reglas de negocio de la calificación del servicio.
 *
 * El token es la única credencial del cliente: no se acepta `negocioId` del
 * cliente (lo resuelve el middleware multitenant) ni identificadores de la
 * reserva en el cuerpo. La reserva, el cliente, el barbero y el servicio se
 * derivan del token, lo que impide IDOR y manipulación de IDs.
 */
@Injectable()
export class CalificacionesService {
  constructor(
    private readonly repository: CalificacionesRepository,
    private readonly tokenService: CalificacionTokenService,
  ) {}

  // -------------------------------------------------------------------------
  // Flujo del cliente (token de invitación)
  // -------------------------------------------------------------------------

  /** Valida el token y devuelve solo los datos mínimos de la reserva. */
  async validarInvitacion(
    token: string,
  ): Promise<ValidacionInvitacionResponseDto> {
    const { token: registro, reserva } = await this.resolverInvitacion(token);

    return {
      valido: true,
      reserva: this.resumenReserva(reserva),
      expiraEn: registro.expiraEn,
      estrellasMaximas: 5,
    };
  }

  /**
   * Registra la valoración derivando todos los identificadores del token.
   * El `negocioId` nunca llega desde el cuerpo: lo resuelve el aislamiento.
   */
  async registrarCalificacion(
    token: string,
    dto: RegistrarCalificacionDto,
  ): Promise<CalificacionRegistradaResponseDto> {
    const { token: registro, reserva } = await this.resolverInvitacion(token);

    const creada = await this.repository.registrar(
      {
        reservaId: reserva.id,
        clienteId: reserva.clienteId,
        barberoId: reserva.barberoId,
        servicioId: reserva.servicioId,
        estrellas: dto.estrellas,
        comentario: dto.comentario ?? null,
      },
      registro.id,
    );

    return {
      id: creada.id,
      reservaId: creada.reservaId,
      estrellas: creada.estrellas,
      comentario: creada.comentario,
      creadoEn: creada.creadoEn,
    };
  }

  /**
   * Resuelve y valida el token de una sola vez.
   *
   * Todos los fallos de token comparten el mismo mensaje para no revelar si un
   * token existió, venció o ya se usó. Un token usado responde 409 porque la
   * reserva ya está calificada (conflicto de estado, no enlace inválido).
   */
  private async resolverInvitacion(token: string): Promise<{
    token: TokenCalificacionRegistro;
    reserva: ReservaCalificable;
  }> {
    const tokenHash = this.tokenService.hashearToken(token);
    const registro = await this.repository.obtenerTokenPorHash(tokenHash);

    if (!registro) {
      throw new BadRequestException(MENSAJE_INVITACION_INVALIDA);
    }

    if (registro.usadoEn) {
      throw new ConflictException(MENSAJE_TOKEN_NO_DISPONIBLE);
    }

    if (registro.expiraEn.getTime() <= Date.now()) {
      throw new BadRequestException(MENSAJE_INVITACION_INVALIDA);
    }

    const reserva = await this.repository.obtenerReservaParaCalificar(
      registro.reservaId,
    );

    if (!reserva || reserva.status !== ReservationStatus.COMPLETED) {
      throw new BadRequestException(MENSAJE_RESERVA_NO_COMPLETADA);
    }

    if (await this.repository.existeCalificacionDeReserva(reserva.id)) {
      throw new ConflictException(MENSAJE_YA_CALIFICADA);
    }

    return { token: registro, reserva };
  }

  private resumenReserva(reserva: ReservaCalificable): {
    fecha: string;
    horaInicio: string;
    servicio: string;
    barbero: string;
    negocio: string;
  } {
    return {
      fecha: fechaIso(reserva.date),
      horaInicio: reserva.startTime,
      servicio: reserva.servicio.nombre,
      barbero: nombreCompleto(reserva.barbero.usuario),
      negocio: reserva.negocio.nombre,
    };
  }

  // -------------------------------------------------------------------------
  // Consultas administrativas
  // -------------------------------------------------------------------------

  async listar(
    filtro: FiltroCalificacionesDto,
  ): Promise<ListadoCalificacionesResponseDto> {
    this.validarRango(filtro);
    const { datos, total } = await this.repository.listar(filtro);

    return {
      datos: datos.map((fila) => this.mapearAdministrativa(fila)),
      paginacion: {
        pagina: filtro.pagina,
        porPagina: filtro.porPagina,
        total,
        totalPaginas: total === 0 ? 0 : Math.ceil(total / filtro.porPagina),
      },
    };
  }

  async obtenerPorId(id: number): Promise<CalificacionAdminResponseDto> {
    const fila = await this.repository.obtenerPorId(id);

    if (!fila) {
      throw new NotFoundException(MENSAJE_CALIFICACION_NO_ENCONTRADA);
    }

    return this.mapearAdministrativa(fila);
  }

  private mapearAdministrativa(
    fila: CalificacionDetalle,
  ): CalificacionAdminResponseDto {
    return {
      id: fila.id,
      reservaId: fila.reservaId,
      estrellas: fila.estrellas,
      comentario: fila.comentario,
      creadoEn: fila.creadoEn,
      cliente: fila.cliente,
      barbero: fila.barbero,
      servicio: fila.servicio,
      reserva: {
        fecha: fechaIso(fila.reserva.date),
        horaInicio: fila.reserva.startTime,
      },
    };
  }

  // -------------------------------------------------------------------------
  // Estadísticas
  // -------------------------------------------------------------------------

  async obtenerEstadisticasGenerales(
    filtro: FiltroEstadisticasDto,
  ): Promise<EstadisticasGeneralesResponseDto> {
    this.validarRango(filtro);
    const {
      filas,
      totalValoraciones,
      reservasCalificadas,
      reservasPendientes,
    } = await this.repository.obtenerEstadisticasGenerales(filtro);

    const reservasCompletadas = reservasCalificadas + reservasPendientes;
    const distribucion = distribucionVacia();
    aplicarDistribucion(distribucion, filas);

    return {
      promedio: promedioDe(filas),
      totalValoraciones,
      distribucion,
      reservasCompletadas,
      reservasCalificadas,
      reservasPendientes,
      participacionClientes:
        reservasCompletadas === 0
          ? 0
          : redondearDos((reservasCalificadas / reservasCompletadas) * 100),
    };
  }

  async obtenerEstadisticasBarberos(
    filtro: FiltroEstadisticasDto,
  ): Promise<EstadisticasBarberosResponseDto> {
    this.validarRango(filtro);
    const { filas, barberos } =
      await this.repository.obtenerGruposPorBarbero(filtro);
    const nombres = new Map(barberos.map((barbero) => [barbero.id, barbero]));

    const datos = this.agruparPorDimension(filas).map((grupo) => {
      const barbero = nombres.get(grupo.clave);
      const distribucion = distribucionVacia();
      aplicarDistribucion(distribucion, grupo.filas);
      const total = grupo.filas.reduce((suma, fila) => suma + fila.total, 0);

      const item: EstadisticaBarberoResponseDto = {
        barberoId: grupo.clave,
        nombre: barbero?.usuario.nombre ?? `Barbero ${grupo.clave}`,
        apellido: barbero?.usuario.apellido ?? null,
        promedio: promedioDe(grupo.filas),
        totalValoraciones: total,
        distribucion,
      };

      return item;
    });

    datos.sort(
      (a, b) =>
        (b.promedio ?? -1) - (a.promedio ?? -1) ||
        b.totalValoraciones - a.totalValoraciones,
    );

    return { datos };
  }

  async obtenerEstadisticasServicios(
    filtro: FiltroEstadisticasDto,
  ): Promise<EstadisticasServiciosResponseDto> {
    this.validarRango(filtro);
    const { filas, servicios } =
      await this.repository.obtenerGruposPorServicio(filtro);
    const nombres = new Map(
      servicios.map((servicio) => [servicio.id, servicio]),
    );

    const datos = this.agruparPorDimension(filas).map((grupo) => {
      const distribucion = distribucionVacia();
      aplicarDistribucion(distribucion, grupo.filas);
      const total = grupo.filas.reduce((suma, fila) => suma + fila.total, 0);

      const item: EstadisticaServicioResponseDto = {
        servicioId: grupo.clave,
        nombre: nombres.get(grupo.clave)?.nombre ?? `Servicio ${grupo.clave}`,
        promedio: promedioDe(grupo.filas),
        totalValoraciones: total,
        distribucion,
      };

      return item;
    });

    datos.sort(
      (a, b) =>
        (b.promedio ?? -1) - (a.promedio ?? -1) ||
        b.totalValoraciones - a.totalValoraciones,
    );

    return { datos };
  }

  /** Convierte filas planas (clave, estrellas, total) en grupos por clave. */
  private agruparPorDimension(
    filas: GrupoDimensionEstrellas[],
  ): { clave: number; filas: GrupoEstrellas[] }[] {
    const grupos = new Map<number, GrupoEstrellas[]>();

    for (const fila of filas) {
      const actual = grupos.get(fila.clave) ?? [];
      actual.push({ estrellas: fila.estrellas, total: fila.total });
      grupos.set(fila.clave, actual);
    }

    return [...grupos.entries()].map(([clave, filasGrupo]) => ({
      clave,
      filas: filasGrupo,
    }));
  }

  private validarRango(
    filtro: FiltroEstadisticasDto | FiltroCalificacionesDto,
  ): void {
    if (filtro.desde && filtro.hasta && filtro.desde > filtro.hasta) {
      throw new BadRequestException(MENSAJE_RANGO_INVALIDO);
    }
  }
}
