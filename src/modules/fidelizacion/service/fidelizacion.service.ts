import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  CLAVES_CONFIGURACION,
  LIMITES_INSIGNIAS_TARJETA,
  RECOMPENSA_FIDELIZACION_POR_DEFECTO,
  VALORES_POR_DEFECTO_OPERATIVOS,
} from '../../configuracion/configuracion.constants';
import { ConfiguracionService } from '../../configuracion/service/configuracion.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';
import {
  RecompensaTarjetaDto,
  TarjetaCompletadaDto,
  TarjetaFidelizacionResponseDto,
} from '../dto/tarjeta-fidelizacion-response.dto';
import { FidelizacionRepository } from '../repository/fidelizacion.repository';

/**
 * Reglas de fidelización HE-11.
 *
 * La tarjeta se crea de forma perezosa e idempotente (al consultar el progreso o
 * al acreditar la primera visita), de modo que un cliente sin visitas ve
 * directamente "0 de 10" y no hay que provisionar tarjetas en el login.
 */
@Injectable()
export class FidelizacionService {
  constructor(
    private readonly repository: FidelizacionRepository,
    private readonly configuracionService: ConfiguracionService,
    private readonly aislamiento: NegocioAislamientoService,
  ) {}

  /** Crea o activa la tarjeta del cliente en la barbería del contexto. */
  async asegurarTarjeta(clienteId: number): Promise<void> {
    await this.repository.asegurarTarjeta(clienteId);
  }

  /**
   * Progreso de la tarjeta del cliente autenticado.
   *
   * @throws {ForbiddenException} si se pide la tarjeta de otra persona
   * (HE-11-HU-03: el sistema rechaza el acceso al recurso ajeno).
   */
  async obtenerProgreso(
    clienteId: number,
    clienteAutenticadoId: number,
  ): Promise<TarjetaFidelizacionResponseDto> {
    if (clienteId !== clienteAutenticadoId) {
      throw new ForbiddenException(
        'No puedes consultar la tarjeta de otro cliente',
      );
    }

    const meta = await this.obtenerMeta();

    const [tarjeta, completadas, recompensas] = await Promise.all([
      this.repository.asegurarTarjeta(clienteId),
      this.repository.listarTarjetasCompletadas(clienteId),
      this.repository.listarRecompensas(clienteId),
    ]);

    const tarjetasCompletadas: TarjetaCompletadaDto[] = completadas.map(
      (completada) => ({
        ciclo: completada.ciclo,
        insignias: completada.insignias,
        completadaEn: completada.completadaEn,
      }),
    );

    const recompensasDto: RecompensaTarjetaDto[] = recompensas.map(
      (recompensa) => ({
        id: recompensa.id,
        ciclo: recompensa.ciclo,
        descripcion: recompensa.descripcion,
        estado: recompensa.estado,
        emitidaEn: recompensa.emitidaEn,
        canjeadaEn: recompensa.canjeadaEn,
      }),
    );

    return {
      clienteId,
      negocioId: this.aislamiento.negocioIdRequerido(),
      meta,
      tarjetaActual: {
        id: tarjeta.id,
        ciclo: tarjeta.ciclo,
        insignias: tarjeta.insignias,
        faltan: Math.max(meta - tarjeta.insignias, 0),
      },
      tarjetasCompletadas,
      recompensas: recompensasDto,
    };
  }

  /**
   * Acredita una insignia por una reserva COMPLETED.
   *
   * @returns `true` si se otorgó ahora; `false` si la reserva ya estaba
   * acreditada.
   */
  async acreditarReservaCompletada(
    reservaId: number,
    clienteId: number,
  ): Promise<boolean> {
    const [meta, descripcion] = await Promise.all([
      this.obtenerMeta(),
      this.obtenerDescripcionRecompensa(),
    ]);

    return this.repository.acreditar(clienteId, reservaId, meta, descripcion);
  }

  private obtenerMeta(): Promise<number> {
    return this.configuracionService.obtenerNumero(
      CLAVES_CONFIGURACION.FIDELIZACION_INSIGNIAS_POR_TARJETA,
      VALORES_POR_DEFECTO_OPERATIVOS.FIDELIZACION_INSIGNIAS_POR_TARJETA,
      LIMITES_INSIGNIAS_TARJETA,
    );
  }

  private obtenerDescripcionRecompensa(): Promise<string> {
    return this.configuracionService.obtenerTexto(
      CLAVES_CONFIGURACION.FIDELIZACION_RECOMPENSA_DESCRIPCION,
      RECOMPENSA_FIDELIZACION_POR_DEFECTO,
    );
  }
}
