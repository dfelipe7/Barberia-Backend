import * as crypto from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import {
  CLAVES_CONFIGURACION,
  LIMITES_INSIGNIAS_TARJETA,
  RECOMPENSA_FIDELIZACION_POR_DEFECTO,
  VALORES_POR_DEFECTO_OPERATIVOS,
} from '../../configuracion/configuracion.constants';
import { ConfiguracionService } from '../../configuracion/service/configuracion.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';
import {
  ClienteRecompensasResponseDto,
  ConfiguracionFidelizacionResponseDto,
  ConfigurarFidelizacionDto,
} from '../dto/fidelizacion-gestion.dto';
import {
  HitoFidelizacionDto,
  RecompensaTarjetaDto,
  TarjetaCompletadaDto,
  TarjetaFidelizacionResponseDto,
} from '../dto/tarjeta-fidelizacion-response.dto';
import {
  FidelizacionRepository,
  HitoFidelizacionConfig,
  ResultadoAcreditacion,
} from '../repository/fidelizacion.repository';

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

    const [hitos, tarjeta, completadas, recompensas] = await Promise.all([
      this.obtenerHitos(meta),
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
        posicion: recompensa.posicion,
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
      hitos,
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

  /** Configuración vigente de la tarjeta y premios por posición. */
  async obtenerConfiguracion(): Promise<ConfiguracionFidelizacionResponseDto> {
    const meta = await this.obtenerMeta();
    const hitos = await this.obtenerHitos(meta);
    return { meta, hitos };
  }

  /** Actualiza la meta de sellos y los premios por posición del negocio. */
  async guardarConfiguracion(
    dto: ConfigurarFidelizacionDto,
  ): Promise<ConfiguracionFidelizacionResponseDto> {
    const negocioId = this.aislamiento.negocioIdRequerido();
    const posicionesVistas = new Set<number>();
    const hitosNormalizados: HitoFidelizacionConfig[] = [];

    for (const hito of dto.hitos) {
      if (hito.posicion < 1 || hito.posicion > dto.meta) {
        throw new BadRequestException(
          `La posición ${hito.posicion} debe estar entre 1 y ${dto.meta}`,
        );
      }
      if (posicionesVistas.has(hito.posicion)) {
        throw new BadRequestException(
          `La posición ${hito.posicion} está repetida en los premios`,
        );
      }
      const descripcion = hito.descripcion.trim();
      if (!descripcion) {
        throw new BadRequestException(
          `La descripción del premio en la posición ${hito.posicion} es obligatoria`,
        );
      }
      posicionesVistas.add(hito.posicion);
      hitosNormalizados.push({ posicion: hito.posicion, descripcion });
    }

    hitosNormalizados.sort((a, b) => a.posicion - b.posicion);

    const descripcionMeta =
      hitosNormalizados.find((h) => h.posicion === dto.meta)?.descripcion ??
      hitosNormalizados[hitosNormalizados.length - 1]?.descripcion ??
      RECOMPENSA_FIDELIZACION_POR_DEFECTO;

    await Promise.all([
      this.configuracionService.guardarNumero(
        negocioId,
        CLAVES_CONFIGURACION.FIDELIZACION_INSIGNIAS_POR_TARJETA,
        dto.meta,
      ),
      this.configuracionService.guardarTexto(
        negocioId,
        CLAVES_CONFIGURACION.FIDELIZACION_HITOS,
        JSON.stringify(hitosNormalizados),
      ),
      this.configuracionService.guardarTexto(
        negocioId,
        CLAVES_CONFIGURACION.FIDELIZACION_RECOMPENSA_DESCRIPCION,
        descripcionMeta,
      ),
    ]);

    return { meta: dto.meta, hitos: hitosNormalizados };
  }

  /** Busca cliente y sus recompensas/progreso por correo o teléfono (uso de staff). */
  async buscarRecompensasPorTelefono(
    termino: string,
  ): Promise<ClienteRecompensasResponseDto> {
    const limpio = termino.trim();
    if (limpio.includes('@')) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpio)) {
        throw new BadRequestException('Ingresa un correo electrónico válido');
      }
    } else {
      const digitos = limpio.replace(/\D/g, '');
      if (digitos.length < 7) {
        throw new BadRequestException(
          'Ingresa un teléfono válido (mínimo 7 dígitos) o un correo electrónico',
        );
      }
    }

    const cliente = await this.repository.buscarClientePorTermino(limpio);
    if (!cliente) {
      throw new NotFoundException(
        'No se encontró ningún cliente con ese teléfono o correo en esta barbería',
      );
    }

    const meta = await this.obtenerMeta();
    const [tarjeta, completadas, recompensas] = await Promise.all([
      this.repository.asegurarTarjeta(cliente.id),
      this.repository.listarTarjetasCompletadas(cliente.id),
      this.repository.listarRecompensas(cliente.id),
    ]);

    return {
      cliente,
      meta,
      tarjetaActual: {
        id: tarjeta.id,
        ciclo: tarjeta.ciclo,
        insignias: tarjeta.insignias,
        faltan: Math.max(meta - tarjeta.insignias, 0),
      },
      tarjetasCompletadas: completadas.map((c) => ({
        ciclo: c.ciclo,
        insignias: c.insignias,
        completadaEn: c.completadaEn,
      })),
      recompensas: recompensas.map((r) => ({
        id: r.id,
        ciclo: r.ciclo,
        posicion: r.posicion,
        descripcion: r.descripcion,
        estado: r.estado,
        emitidaEn: r.emitidaEn,
        canjeadaEn: r.canjeadaEn,
      })),
    };
  }

  /** Marca una recompensa disponible como canjeada (uso de staff). */
  async canjearRecompensa(recompensaId: number): Promise<RecompensaTarjetaDto> {
    const canjeada = await this.repository.canjearRecompensa(recompensaId);
    return {
      id: canjeada.id,
      ciclo: canjeada.ciclo,
      posicion: canjeada.posicion,
      descripcion: canjeada.descripcion,
      estado: canjeada.estado,
      emitidaEn: canjeada.emitidaEn,
      canjeadaEn: canjeada.canjeadaEn,
    };
  }

  /**
   * Acredita una insignia por una reserva COMPLETED.
   */
  async acreditarReservaCompletada(
    reservaId: number,
    clienteId: number,
  ): Promise<ResultadoAcreditacion> {
    const meta = await this.obtenerMeta();
    const hitos = await this.obtenerHitos(meta);

    return this.repository.acreditar(clienteId, reservaId, meta, hitos);
  }

  private async obtenerHitos(meta: number): Promise<HitoFidelizacionDto[]> {
    const texto = await this.configuracionService.obtenerTexto(
      CLAVES_CONFIGURACION.FIDELIZACION_HITOS,
      '',
    );

    let crudo: unknown = null;
    if (texto.trim()) {
      try {
        crudo = JSON.parse(texto);
      } catch {
        crudo = null;
      }
    }

    if (Array.isArray(crudo)) {
      const validos = crudo
        .filter(
          (item): item is { posicion: number; descripcion: string } =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as { posicion?: unknown }).posicion === 'number' &&
            Number.isInteger((item as { posicion: number }).posicion) &&
            (item as { posicion: number }).posicion >= 1 &&
            (item as { posicion: number }).posicion <= meta &&
            typeof (item as { descripcion?: unknown }).descripcion ===
              'string' &&
            (item as { descripcion: string }).descripcion.trim().length > 0,
        )
        .map((item) => ({
          posicion: item.posicion,
          descripcion: item.descripcion.trim(),
        }))
        .sort((a, b) => a.posicion - b.posicion);

      if (validos.length > 0) {
        return validos;
      }
    }

    const descripcionPorDefecto = await this.obtenerDescripcionRecompensa();
    return [{ posicion: meta, descripcion: descripcionPorDefecto }];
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

  async vincularReservaInvitado(
    clienteAutenticadoId: number,
    reservaId: number,
    tokenGestion: string,
  ): Promise<TarjetaFidelizacionResponseDto> {
    const reserva = await this.repository.obtenerReservaParaVincular(reservaId);
    const tokenLimpio = tokenGestion.trim();

    if (
      !reserva ||
      !tokenLimpio ||
      !this.compararTokenGestion(tokenLimpio, reserva.gestionTokenHash)
    ) {
      throw new NotFoundException(
        'No pudimos verificar esa reserva. Revisa el número y el código de gestión.',
      );
    }

    if (reserva.clienteId !== clienteAutenticadoId) {
      await this.repository.vincularReservaACliente(
        reserva.id,
        clienteAutenticadoId,
      );
    }

    if (reserva.status === ReservationStatus.COMPLETED) {
      await this.acreditarReservaCompletada(reserva.id, clienteAutenticadoId);
    }

    return this.obtenerProgreso(clienteAutenticadoId, clienteAutenticadoId);
  }

  private compararTokenGestion(
    tokenProporcionado: string,
    hashAlmacenado: string | null,
  ): boolean {
    if (!hashAlmacenado || !tokenProporcionado) {
      return false;
    }
    const hashCalculado = crypto
      .createHash('sha256')
      .update(tokenProporcionado)
      .digest('hex');
    const bufferCalculado = Buffer.from(hashCalculado, 'utf8');
    const bufferAlmacenado = Buffer.from(hashAlmacenado, 'utf8');
    if (bufferCalculado.length !== bufferAlmacenado.length) {
      return false;
    }
    return crypto.timingSafeEqual(bufferCalculado, bufferAlmacenado);
  }
}
