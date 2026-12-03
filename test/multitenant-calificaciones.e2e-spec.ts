/// <reference types="jest" />
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { MariaDbConnection } from './helpers/mariadb-test-container';
import { PrismaClient } from '../generated/prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { ReservationStatus } from '../generated/prisma/enums';

/**
 * Integración real (MariaDB 11 efímero) de la persistencia de calificaciones.
 *
 * Aplica las migraciones REALES del proyecto y comprueba, contra el motor:
 *  1. Las tablas `calificaciones_servicio` y `tokens_calificacion` existen.
 *  2. `UNIQUE(negocioId, reservaId)` impide una segunda valoración (concurrencia).
 *  3. El CHECK de estrellas rechaza valores fuera de 1..5.
 *  4. Una FK compuesta impide calificar una reserva de OTRO negocio.
 *  5. El token guardado es único por reserva y por hash.
 *  6. Borrar una reserva calificada queda restringido por la FK.
 *
 * Se omite (no falla) si no hay Docker disponible y `MARIADB_TEST_SKIP=1`.
 */

const OMITIR_SIN_DOCKER = process.env.MARIADB_TEST_SKIP === '1';

const NEGOCIO_A = 1;
const NEGOCIO_B = 2;

interface Semilla {
  reservaAId: number;
  reservaA2Id: number;
  reservaBId: number;
  clienteAId: number;
  barberoAId: number;
  servicioAId: number;
}

describe('Persistencia de calificaciones (MariaDB real)', () => {
  let conexion: MariaDbConnection | undefined;
  let prisma: PrismaClient;
  let semilla: Semilla;

  beforeAll(async () => {
    if (OMITIR_SIN_DOCKER) {
      return;
    }

    conexion = await MariaDbConnection.start();

    execFileSync(
      process.execPath,
      [
        join(__dirname, '..', 'node_modules', 'prisma', 'build', 'index.js'),
        'migrate',
        'deploy',
      ],
      {
        cwd: join(__dirname, '..'),
        env: { ...process.env, DATABASE_URL: conexion.urlBase },
        stdio: 'pipe',
        encoding: 'utf8',
      },
    );

    const url = new URL(conexion.urlBase);
    const adapter = new PrismaMariaDb({
      host: url.hostname,
      port: Number(url.port),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.substring(1),
      connectionLimit: 5,
    });

    prisma = new PrismaClient({ adapter });

    semilla = await sembrarDosNegocios();
  }, 300000);

  afterAll(async () => {
    await prisma?.$disconnect();
    conexion?.stop();
  });

  async function sembrarDosNegocios(): Promise<Semilla> {
    const negocioA = await prisma.negocio.create({
      data: { slug: 'calif-a', nombre: 'Calificaciones A' },
    });
    const negocioB = await prisma.negocio.create({
      data: { slug: 'calif-b', nombre: 'Calificaciones B' },
    });

    const usuarioA = await prisma.usuario.create({
      data: {
        email: 'calif-a@test.local',
        nombre: 'Ana',
        apellido: 'A',
        rol: 'PERSONAL',
      },
    });
    const usuarioB = await prisma.usuario.create({
      data: {
        email: 'calif-b@test.local',
        nombre: 'Beto',
        apellido: 'B',
        rol: 'PERSONAL',
      },
    });

    const barberoA = await prisma.barbero.create({
      data: {
        negocioId: negocioA.id,
        usuarioId: usuarioA.id,
        telefono: '3000000000',
        porcentajeComision: 10,
      },
    });
    const barberoB = await prisma.barbero.create({
      data: {
        negocioId: negocioB.id,
        usuarioId: usuarioB.id,
        telefono: '3111111111',
        porcentajeComision: 10,
      },
    });

    const servicioA = await prisma.servicio.create({
      data: {
        negocioId: negocioA.id,
        nombre: 'Corte A',
        precio: 1000,
        duracionMinutos: 30,
      },
    });
    const servicioB = await prisma.servicio.create({
      data: {
        negocioId: negocioB.id,
        nombre: 'Corte B',
        precio: 2000,
        duracionMinutos: 30,
      },
    });

    const clienteA = await prisma.cliente.create({
      data: { negocioId: negocioA.id, nombre: 'Cliente', apellido: 'A' },
    });
    const clienteB = await prisma.cliente.create({
      data: { negocioId: negocioB.id, nombre: 'Cliente', apellido: 'B' },
    });

    const reservaA = await prisma.reservation.create({
      data: {
        negocioId: negocioA.id,
        barberoId: barberoA.id,
        servicioId: servicioA.id,
        clienteId: clienteA.id,
        date: new Date('2026-11-01T00:00:00.000Z'),
        dayOfWeek: 'SUNDAY',
        startTime: '10:00',
        endTime: '10:30',
        status: ReservationStatus.COMPLETED,
      },
    });
    const reservaA2 = await prisma.reservation.create({
      data: {
        negocioId: negocioA.id,
        barberoId: barberoA.id,
        servicioId: servicioA.id,
        clienteId: clienteA.id,
        date: new Date('2026-11-02T00:00:00.000Z'),
        dayOfWeek: 'MONDAY',
        startTime: '11:00',
        endTime: '11:30',
        status: ReservationStatus.COMPLETED,
      },
    });
    const reservaB = await prisma.reservation.create({
      data: {
        negocioId: negocioB.id,
        barberoId: barberoB.id,
        servicioId: servicioB.id,
        clienteId: clienteB.id,
        date: new Date('2026-11-01T00:00:00.000Z'),
        dayOfWeek: 'SUNDAY',
        startTime: '10:00',
        endTime: '10:30',
        status: ReservationStatus.COMPLETED,
      },
    });

    return {
      reservaAId: reservaA.id,
      reservaA2Id: reservaA2.id,
      reservaBId: reservaB.id,
      clienteAId: clienteA.id,
      barberoAId: barberoA.id,
      servicioAId: servicioA.id,
    };
  }

  const crearCalificacion = (over: Record<string, unknown> = {}) =>
    prisma.calificacionServicio.create({
      data: {
        negocioId: NEGOCIO_A,
        reservaId: semilla.reservaAId,
        clienteId: semilla.clienteAId,
        barberoId: semilla.barberoAId,
        servicioId: semilla.servicioAId,
        estrellas: 5,
        comentario: 'Excelente',
        ...over,
      },
    });

  const omitirSiNoHayDocker = () => {
    if (OMITIR_SIN_DOCKER) {
      return true;
    }
    return false;
  };

  it('1. aplica la migración y crea las tablas', async () => {
    if (omitirSiNoHayDocker()) return;

    const tablas = await prisma.$queryRawUnsafe<{ TABLE_NAME: string }[]>(
      `SELECT TABLE_NAME FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME IN ('calificaciones_servicio', 'tokens_calificacion')`,
    );

    expect(tablas.map((fila) => fila.TABLE_NAME).sort()).toEqual([
      'calificaciones_servicio',
      'tokens_calificacion',
    ]);
  });

  it('2. impide dos valoraciones para la misma reserva (concurrencia)', async () => {
    if (omitirSiNoHayDocker()) return;

    await crearCalificacion();

    await expect(crearCalificacion()).rejects.toMatchObject({ code: 'P2002' });
  });

  it('3. rechaza estrellas fuera de 1..5 con el CHECK', async () => {
    if (omitirSiNoHayDocker()) return;

    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO calificaciones_servicio
           (negocioId, reservaId, clienteId, barberoId, servicioId, estrellas, creadoEn)
         VALUES (?, ?, ?, ?, ?, ?, NOW(3))`,
        NEGOCIO_A,
        semilla.reservaA2Id,
        semilla.clienteAId,
        semilla.barberoAId,
        semilla.servicioAId,
        0,
      ),
    ).rejects.toThrow();
  });

  it('4. impide calificar una reserva de otro negocio (FK compuesta)', async () => {
    if (omitirSiNoHayDocker()) return;

    await expect(
      crearCalificacion({
        negocioId: NEGOCIO_B,
        reservaId: semilla.reservaAId,
        clienteId: semilla.clienteAId,
        barberoId: semilla.barberoAId,
        servicioId: semilla.servicioAId,
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('5. el token es único por reserva y por hash', async () => {
    if (omitirSiNoHayDocker()) return;

    const expiraEn = new Date('2027-01-01T00:00:00.000Z');
    const hash = 'a'.repeat(64);

    await prisma.tokenCalificacion.create({
      data: {
        negocioId: NEGOCIO_A,
        reservaId: semilla.reservaAId,
        tokenHash: hash,
        expiraEn,
      },
    });

    // Misma reserva, otro hash: choca con UNIQUE(negocioId, reservaId).
    await expect(
      prisma.tokenCalificacion.create({
        data: {
          negocioId: NEGOCIO_A,
          reservaId: semilla.reservaAId,
          tokenHash: 'b'.repeat(64),
          expiraEn,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    // Otra reserva del mismo negocio, mismo hash: choca con UNIQUE(tokenHash).
    await expect(
      prisma.tokenCalificacion.create({
        data: {
          negocioId: NEGOCIO_A,
          reservaId: semilla.reservaBId,
          tokenHash: hash,
          expiraEn,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('6. la FK restringe borrar una reserva calificada', async () => {
    if (omitirSiNoHayDocker()) return;

    await expect(
      prisma.reservation.delete({ where: { id: semilla.reservaAId } }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
});
