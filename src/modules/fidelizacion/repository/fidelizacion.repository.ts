import { Injectable } from '@nestjs/common';
import {
  EstadoRecompensa,
  EstadoTarjetaFidelizacion,
} from '../../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';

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
        descripcion: true,
        estado: true,
        emitidaEn: true,
        canjeadaEn: true,
      },
    });
  }

  /**
   * Acredita una insignia por la reserva indicada.
   *
   * @returns `true` si se otorgó ahora; `false` si esa reserva ya estaba
   * acreditada (reintento idempotente).
   */
  async acreditar(
    clienteId: number,
    reservaId: number,
    meta: number,
    descripcionRecompensa: string,
  ): Promise<boolean> {
    const negocioId = this.aislamiento.negocioIdRequerido();

    try {
      return await this.prisma.$transaction(async (tx) => {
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

        if (!tarjeta) {
          tarjeta = await tx.tarjetaFidelizacion.create({
            data: { negocioId, clienteId, ciclo: 1 },
          });
        }

        await tx.insignia.create({
          data: { negocioId, clienteId, reservaId, tarjetaId: tarjeta.id },
        });

        const actualizada = await tx.tarjetaFidelizacion.update({
          where: { id: tarjeta.id },
          data: { insignias: { increment: 1 } },
        });

        if (actualizada.insignias < meta) {
          return true;
        }

        // Tarjeta completa: se cierra el ciclo, se emite la recompensa y se
        // abre el siguiente en 0.
        await tx.tarjetaFidelizacion.update({
          where: { id: tarjeta.id },
          data: {
            insignias: meta,
            estado: EstadoTarjetaFidelizacion.COMPLETADA,
            completadaEn: new Date(),
          },
        });

        await tx.recompensa.create({
          data: {
            negocioId,
            tarjetaId: tarjeta.id,
            clienteId,
            ciclo: tarjeta.ciclo,
            descripcion: descripcionRecompensa,
          },
        });

        await tx.tarjetaFidelizacion.create({
          data: { negocioId, clienteId, ciclo: tarjeta.ciclo + 1 },
        });

        return true;
      });
    } catch (error) {
      // La insignia de esta reserva ya existe: el reintento no suma otra.
      if (esConflictoUnico(error)) {
        return false;
      }
      throw error;
    }
  }
}
