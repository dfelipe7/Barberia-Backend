import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoRecompensa,
  EstadoTarjetaFidelizacion,
} from '../../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';

export interface HitoFidelizacionConfig {
  posicion: number;
  descripcion: string;
}

export interface ResultadoAcreditacion {
  acreditada: boolean;
  recompensasDesbloqueadas: RecompensaRegistro[];
}

export interface ClienteResumenFidelizacion {
  id: number;
  nombre: string;
  apellido: string | null;
  telefono: string | null;
  email: string | null;
}

/** Tarjeta de fidelización tal como la consumen el servicio y la respuesta. */
export interface TarjetaRegistro {
  id: number;
  ciclo: number;
  insignias: number;
  estado: EstadoTarjetaFidelizacion;
  completadaEn: Date | null;
}

export interface RecompensaRegistro {
  id: number;
  ciclo: number;
  posicion: number;
  descripcion: string;
  estado: EstadoRecompensa;
  emitidaEn: Date;
  canjeadaEn: Date | null;
}

/** `true` si el error es una violación de índice único de Prisma. */
function esConflictoUnico(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

/**
 * Acceso a las tablas de fidelización (HE-11).
 *
 * Todo el acceso va acotado al negocio del contexto. La acreditación se hace en
 * UNA transacción: el índice único `(negocioId, reservaId)` de `insignias` es el
 * candado de idempotencia y el contador de la tarjeta se mueve en el mismo
 * commit, de modo que no puede existir una insignia sin contador (ni al revés).
 *
 * La transacción NO pasa por la extensión de aislamiento (Prisma no la aplica
 * dentro de `$transaction`), por eso cada operación lleva el `negocioId`
 * explícito.
 */
@Injectable()
export class FidelizacionRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aislamiento: NegocioAislamientoService,
  ) {}

  /** Tarjeta ACTIVA del cliente en el negocio, o `null` si aún no tiene. */
  async obtenerTarjetaActiva(
    clienteId: number,
  ): Promise<TarjetaRegistro | null> {
    return this.prisma.tarjetaFidelizacion.findFirst({
      where: this.aislamiento.filtroLectura({
        clienteId,
        estado: EstadoTarjetaFidelizacion.ACTIVA,
      }),
      orderBy: { ciclo: 'desc' },
    });
  }

  /**
   * Devuelve la tarjeta activa y la crea si no existe.
   *
   * Idempotente: dos altas simultáneas chocan contra
   * `(negocioId, clienteId, ciclo)` y la perdedora relee la tarjeta creada por
   * la ganadora.
   */
  async asegurarTarjeta(clienteId: number): Promise<TarjetaRegistro> {
    const existente = await this.obtenerTarjetaActiva(clienteId);

    if (existente) {
      return existente;
    }

    try {
      return await this.prisma.tarjetaFidelizacion.create({
        data: {
          negocioId: this.aislamiento.negocioIdRequerido(),
          clienteId,
          ciclo: 1,
        },
      });
    } catch (error) {
      if (esConflictoUnico(error)) {
        const creada = await this.obtenerTarjetaActiva(clienteId);
        if (creada) {
          return creada;
        }
      }
      throw error;
    }
  }

  /** Ciclos ya completados del cliente, del más reciente al más antiguo. */
  async listarTarjetasCompletadas(
    clienteId: number,
  ): Promise<TarjetaRegistro[]> {
    return this.prisma.tarjetaFidelizacion.findMany({
      where: this.aislamiento.filtroLectura({
        clienteId,
        estado: EstadoTarjetaFidelizacion.COMPLETADA,
      }),
      orderBy: { ciclo: 'desc' },
    });
  }

  /** Recompensas del cliente, de la más reciente a la más antigua. */
  async listarRecompensas(clienteId: number): Promise<RecompensaRegistro[]> {
    return this.prisma.recompensa.findMany({
      where: this.aislamiento.filtroLectura({ clienteId }),
      orderBy: { emitidaEn: 'desc' },
      select: {
        id: true,
        ciclo: true,
        posicion: true,
        descripcion: true,
        estado: true,
        emitidaEn: true,
        canjeadaEn: true,
      },
    });
  }

  /** Busca un cliente del negocio por correo o teléfono (prioriza cuentas vinculadas). */
  async buscarClientePorTermino(
    termino: string,
  ): Promise<ClienteResumenFidelizacion | null> {
    const limpio = termino.trim();
    if (!limpio) {
      return null;
    }

    if (limpio.includes('@')) {
      const correo = limpio.toLowerCase();
      const candidatos = await this.prisma.cliente.findMany({
        where: this.aislamiento.filtroLectura({
          OR: [{ email: correo }, { email: { contains: correo } }],
        }),
        orderBy: [{ googleId: 'desc' }, { usuarioId: 'desc' }, { id: 'desc' }],
        take: 10,
        select: {
          id: true,
          nombre: true,
          apellido: true,
          telefono: true,
          email: true,
        },
      });

      const exacto = candidatos.find(
        (c) => (c.email ?? '').toLowerCase().trim() === correo,
      );
      const elegido = exacto ?? candidatos[0];
      return elegido
        ? {
            id: elegido.id,
            nombre: elegido.nombre,
            apellido: elegido.apellido,
            telefono: elegido.telefono,
            email: elegido.email,
          }
        : null;
    }

    const digitos = limpio.replace(/\D/g, '');
    if (!digitos) {
      return null;
    }

    const sufijo = digitos.length > 7 ? digitos.slice(-7) : digitos;

    const candidatos = await this.prisma.cliente.findMany({
      where: this.aislamiento.filtroLectura({
        OR: [
          { telefono: limpio },
          { telefono: { contains: digitos } },
          { telefono: { contains: sufijo } },
        ],
      }),
      orderBy: [{ googleId: 'desc' }, { usuarioId: 'desc' }, { id: 'desc' }],
      take: 10,
      select: {
        id: true,
        nombre: true,
        apellido: true,
        telefono: true,
        email: true,
      },
    });

    const coincidenciaExacta = candidatos.find(
      (c) => (c.telefono ?? '').replace(/\D/g, '') === digitos,
    );
    const elegido = coincidenciaExacta ?? candidatos[0];
    if (!elegido) {
      return null;
    }

    return {
      id: elegido.id,
      nombre: elegido.nombre,
      apellido: elegido.apellido,
      telefono: elegido.telefono,
      email: elegido.email,
    };
  }

  /** Marca una recompensa DISPONIBLE del negocio activo como CANJEADA. */
  async canjearRecompensa(recompensaId: number): Promise<RecompensaRegistro> {
    const existente = await this.prisma.recompensa.findFirst({
      where: this.aislamiento.filtroLectura({ id: recompensaId }),
      select: {
        id: true,
        ciclo: true,
        posicion: true,
        descripcion: true,
        estado: true,
        emitidaEn: true,
        canjeadaEn: true,
      },
    });

    if (!existente) {
      throw new NotFoundException('Recompensa no encontrada en este negocio');
    }

    if (existente.estado === EstadoRecompensa.CANJEADA) {
      throw new ConflictException('Esta recompensa ya fue canjeada');
    }

    const ahora = new Date();
    const resultado = await this.prisma.recompensa.updateMany({
      where: this.aislamiento.filtroLectura({
        id: recompensaId,
        estado: EstadoRecompensa.DISPONIBLE,
      }),
      data: {
        estado: EstadoRecompensa.CANJEADA,
        canjeadaEn: ahora,
      },
    });

    if (resultado.count === 0) {
      throw new ConflictException('La recompensa ya no está disponible');
    }

    return {
      ...existente,
      estado: EstadoRecompensa.CANJEADA,
      canjeadaEn: ahora,
    };
  }

  /**
   * Acredita una insignia por la reserva indicada y emite las recompensas de los
   * hitos alcanzados.
   */
  async acreditar(
    clienteId: number,
    reservaId: number,
    meta: number,
    hitos: HitoFidelizacionConfig[],
  ): Promise<ResultadoAcreditacion> {
    const negocioId = this.aislamiento.negocioIdRequerido();
    const recompensasDesbloqueadas: RecompensaRegistro[] = [];

    try {
      await this.prisma.$transaction(async (tx): Promise<void> => {
        // Serializa las acreditaciones de ESTE cliente: dos reservas completadas
        // a la vez no pueden abrir dos ciclos ni desbordar el contador.
        await tx.$queryRaw`
          SELECT id FROM Cliente
           WHERE id = ${clienteId}
             AND negocioId = ${negocioId}
           FOR UPDATE`;

        let tarjeta = await tx.tarjetaFidelizacion.findFirst({
          where: {
            negocioId,
            clienteId,
            estado: EstadoTarjetaFidelizacion.ACTIVA,
          },
          orderBy: { ciclo: 'desc' },
        });

        tarjeta ??= await tx.tarjetaFidelizacion.create({
          data: { negocioId, clienteId, ciclo: 1 },
        });

        await tx.insignia.create({
          data: { negocioId, clienteId, reservaId, tarjetaId: tarjeta.id },
        });

        const actualizada = await tx.tarjetaFidelizacion.update({
          where: { id: tarjeta.id },
          data: { insignias: { increment: 1 } },
        });

        const posicionActual = Math.min(actualizada.insignias, meta);
        const hito = hitos.find((item) => item.posicion === posicionActual);

        if (hito) {
          const creada = await tx.recompensa.create({
            data: {
              negocioId,
              tarjetaId: tarjeta.id,
              clienteId,
              ciclo: tarjeta.ciclo,
              posicion: hito.posicion,
              descripcion: hito.descripcion,
            },
            select: {
              id: true,
              ciclo: true,
              posicion: true,
              descripcion: true,
              estado: true,
              emitidaEn: true,
              canjeadaEn: true,
            },
          });
          recompensasDesbloqueadas.push(creada);
        }

        if (actualizada.insignias >= meta) {
          // Tarjeta completa: se cierra el ciclo y se abre el siguiente en 0.
          await tx.tarjetaFidelizacion.update({
            where: { id: tarjeta.id },
            data: {
              insignias: meta,
              estado: EstadoTarjetaFidelizacion.COMPLETADA,
              completadaEn: new Date(),
            },
          });

          await tx.tarjetaFidelizacion.create({
            data: { negocioId, clienteId, ciclo: tarjeta.ciclo + 1 },
          });
        }
      });

      return { acreditada: true, recompensasDesbloqueadas };
    } catch (error) {
      // La insignia de esta reserva ya existe: el reintento no suma otra.
      if (esConflictoUnico(error)) {
        return { acreditada: false, recompensasDesbloqueadas: [] };
      }
      throw error;
    }
  }

  async obtenerReservaParaVincular(reservaId: number): Promise<{
    id: number;
    clienteId: number;
    status: string;
    gestionTokenHash: string | null;
  } | null> {
    return this.prisma.reservation.findFirst({
      where: this.aislamiento.filtroLectura({ id: reservaId }),
      select: {
        id: true,
        clienteId: true,
        status: true,
        gestionTokenHash: true,
      },
    });
  }

  async vincularReservaACliente(
    reservaId: number,
    nuevoClienteId: number,
  ): Promise<void> {
    await this.prisma.reservation.updateMany({
      where: this.aislamiento.filtroLectura({ id: reservaId }),
      data: { clienteId: nuevoClienteId },
    });
  }
}
