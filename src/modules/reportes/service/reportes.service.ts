import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  ComisionBarberoDto,
  ComisionPendienteDto,
  ComisionesResponseDto,
  IngresoBarberoDto,
  IngresosResponseDto,
  PagoComisionResponseDto,
  ServicioCompletadoDto,
  ServiciosResponseDto,
} from '../dto/dto-respuesta/reportes-response.dto';
import {
  FiltroReportes,
  redondearDos,
  ReportesRepository,
} from '../repository/reportes.repository';

/** Moneda única del negocio según la documentación vigente. */
const MONEDA = 'COP';

interface IdentidadPersonal {
  id?: number | string;
  sub?: number | string;
}

function nombreCompleto(usuario: {
  nombre: string;
  apellido: string | null;
}): string {
  return `${usuario.nombre} ${usuario.apellido ?? ''}`.trim();
}

/**
 * Reglas de los reportes financieros (HE-09).
 *
 * Ingreso = `precioReservado` de reservas COMPLETADAS, filtradas por la fecha
 * de la cita. La comisión usa el porcentaje congelado al completar; las reservas
 * históricas sin snapshot usan el porcentaje vigente (DEBT-010).
 */
@Injectable()
export class ReportesService {
  constructor(private readonly repository: ReportesRepository) {}

  /** HU-01/HU-02/HU-03: total, rango y desglose por barbero. */
  async obtenerIngresos(filtro: FiltroReportes): Promise<IngresosResponseDto> {
    this.validarRango(filtro);
    const { grupos, barberos } = await this.repository.listarIngresos(filtro);
    const nombres = new Map(barberos.map((barbero) => [barbero.id, barbero]));

    const porBarbero: IngresoBarberoDto[] = grupos.map((grupo) => ({
      barberoId: grupo.barberoId,
      nombre: nombres.has(grupo.barberoId)
        ? nombreCompleto(nombres.get(grupo.barberoId)!.usuario)
        : `Barbero ${grupo.barberoId}`,
      ingresos: redondearDos(Number(grupo.ingresos ?? 0)),
      reservas: grupo.reservas,
    }));

    return {
      moneda: MONEDA,
      desde: filtro.desde ?? null,
      hasta: filtro.hasta ?? null,
      totalIngresos: redondearDos(
        porBarbero.reduce((total, item) => total + item.ingresos, 0),
      ),
      totalReservas: porBarbero.reduce(
        (total, item) => total + item.reservas,
        0,
      ),
      porBarbero,
    };
  }

  /** HU-04: detalle de servicios prestados. El barbero solo ve los suyos. */
  async obtenerServicios(
    filtro: FiltroReportes & { limite?: number },
    usuario: IdentidadPersonal | undefined,
    roles: string[] | undefined,
  ): Promise<ServiciosResponseDto> {
    this.validarRango(filtro);
    const barberoId = await this.resolverBarberoAutorizado(
      filtro,
      usuario,
      roles,
    );
    const reservas = await this.repository.listarReservasCompletadas(
      { ...filtro, barberoId },
      filtro.limite ?? 50,
    );

    const servicios: ServicioCompletadoDto[] = reservas.map((reserva) => ({
      reservaId: reserva.id,
      fecha: reserva.date,
      horaInicio: reserva.startTime,
      servicio: reserva.servicio.nombre,
      barberoId: reserva.barberoId,
      barbero: nombreCompleto(reserva.barbero.usuario),
      precio: redondearDos(Number(reserva.precioReservado ?? 0)),
      estadoComision: reserva.pagoComision ? 'PAGADA' : 'PENDIENTE',
    }));

    return {
      moneda: MONEDA,
      limite: filtro.limite ?? 50,
      total: servicios.length,
      servicios,
    };
  }

  /** HU-05/HU-06/HU-07: liquidación, caja neta y comisiones pendientes. */
  async obtenerComisiones(
    filtro: FiltroReportes,
  ): Promise<ComisionesResponseDto> {
    this.validarRango(filtro);
    const reservas = await this.repository.listarReservasCompletadas(filtro);

    const porBarbero = new Map<number, ComisionBarberoDto>();
    const pendientes: ComisionPendienteDto[] = [];

    for (const reserva of reservas) {
      const porcentaje = Number(
        reserva.porcentajeComisionReserva ?? reserva.barbero.porcentajeComision,
      );
      const ingresos = Number(reserva.precioReservado ?? 0);
      const comision = redondearDos((ingresos * porcentaje) / 100);
      const pagado = reserva.pagoComision
        ? redondearDos(Number(reserva.pagoComision.monto))
        : 0;

      let fila = porBarbero.get(reserva.barberoId);
      if (!fila) {
        fila = {
          barberoId: reserva.barberoId,
          nombre: nombreCompleto(reserva.barbero.usuario),
          porcentaje,
          ingresos: 0,
          comision: 0,
          pagado: 0,
          pendiente: 0,
          reservas: 0,
        };
        porBarbero.set(reserva.barberoId, fila);
      }

      fila.ingresos = redondearDos(fila.ingresos + ingresos);
      fila.comision = redondearDos(fila.comision + comision);
      fila.pagado = redondearDos(fila.pagado + pagado);
      fila.pendiente = redondearDos(fila.pendiente + (comision - pagado));
      fila.reservas += 1;

      if (!reserva.pagoComision) {
        pendientes.push({
          reservaId: reserva.id,
          fecha: reserva.date,
          barberoId: reserva.barberoId,
          barbero: nombreCompleto(reserva.barbero.usuario),
          monto: comision,
        });
      }
    }

    const filas = [...porBarbero.values()];
    const totalIngresos = redondearDos(
      filas.reduce((total, fila) => total + fila.ingresos, 0),
    );
    const totalComisiones = redondearDos(
      filas.reduce((total, fila) => total + fila.comision, 0),
    );
    const totalPagado = redondearDos(
      filas.reduce((total, fila) => total + fila.pagado, 0),
    );

    return {
      moneda: MONEDA,
      desde: filtro.desde ?? null,
      hasta: filtro.hasta ?? null,
      totalIngresos,
      totalComisiones,
      cajaNeta: redondearDos(totalIngresos - totalComisiones),
      totalPagado,
      totalPendiente: redondearDos(totalComisiones - totalPagado),
      porBarbero: filas,
      pendientes,
    };
  }

  /** Registra el pago de la comisión de una reserva (parte de HU-07). */
  async pagarComision(reservaId: number): Promise<PagoComisionResponseDto> {
    const pago = await this.repository.registrarPago(reservaId);

    return {
      reservaId: pago.reservaId,
      barberoId: pago.barberoId,
      monto: redondearDos(Number(pago.monto)),
      pagadoEn: pago.pagadoEn,
    };
  }

  private validarRango(filtro: FiltroReportes): void {
    if (filtro.desde && filtro.hasta && filtro.desde > filtro.hasta) {
      throw new BadRequestException(
        'La fecha "desde" no puede ser posterior a la fecha "hasta"',
      );
    }
  }

  private async resolverBarberoAutorizado(
    filtro: FiltroReportes,
    usuario: IdentidadPersonal | undefined,
    roles: string[] | undefined,
  ): Promise<number | undefined> {
    if (roles?.some((rol) => rol === 'SUPERADMIN' || rol === 'ADMINISTRADOR')) {
      return filtro.barberoId;
    }

    if (!roles?.includes('BARBERO')) {
      throw new ForbiddenException(
        'No tiene permiso para consultar estos servicios',
      );
    }

    const usuarioId = Number(usuario?.id ?? usuario?.sub);
    if (!Number.isInteger(usuarioId)) {
      throw new ForbiddenException('La sesión no tiene un usuario válido');
    }

    const barberoId =
      await this.repository.obtenerBarberoIdPorUsuario(usuarioId);
    if (!barberoId) {
      throw new ForbiddenException(
        'El usuario autenticado no tiene un perfil de barbero en este negocio',
      );
    }

    if (filtro.barberoId !== undefined && filtro.barberoId !== barberoId) {
      throw new ForbiddenException(
        'Solo puede consultar sus propios servicios',
      );
    }

    return barberoId;
  }
}
