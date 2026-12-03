import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException } from '@nestjs/common';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';
import {
  CalificacionesRepository,
  MENSAJE_TOKEN_NO_DISPONIBLE,
  MENSAJE_YA_CALIFICADA,
} from './calificaciones.repository';

describe('CalificacionesRepository', () => {
  let repository: CalificacionesRepository;

  const prisma = {
    $transaction: jest.fn(),
    tokenCalificacion: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    calificacionServicio: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      groupBy: jest.fn(),
    },
    reservation: {
      findFirst: jest.fn(),
      count: jest.fn(),
    },
    barbero: { findMany: jest.fn() },
    servicio: { findMany: jest.fn() },
  };

  const aislamiento = {
    filtroLectura: jest.fn(),
    filtroEscritura: jest.fn(),
    negocioIdRequerido: jest.fn(),
  };

  const filaDetalle = {
    id: 11,
    reservaId: 42,
    clienteId: 7,
    barberoId: 3,
    servicioId: 2,
    estrellas: 5,
    comentario: 'Excelente',
    creadoEn: new Date('2026-12-03T15:04:05.000Z'),
    cliente: { nombre: 'Ana', apellido: 'Gómez' },
    barbero: { usuario: { nombre: 'Carlos', apellido: 'Pérez' } },
    servicio: { nombre: 'Corte clásico' },
    reserva: {
      date: new Date('2026-11-20T00:00:00.000Z'),
      startTime: '15:30',
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CalificacionesRepository,
        { provide: PrismaService, useValue: prisma },
        { provide: NegocioAislamientoService, useValue: aislamiento },
      ],
    }).compile();

    repository = module.get<CalificacionesRepository>(CalificacionesRepository);
    jest.clearAllMocks();

    aislamiento.filtroLectura.mockImplementation(
      (where: Record<string, unknown>) => ({ ...where, negocioId: 1 }),
    );
    aislamiento.filtroEscritura.mockImplementation(
      (where: Record<string, unknown>) => ({ ...where, negocioId: 1 }),
    );
    aislamiento.negocioIdRequerido.mockReturnValue(1);
    prisma.$transaction.mockImplementation(
      async (callback: (tx: typeof prisma) => unknown) => callback(prisma),
    );
  });

  describe('invitaciones', () => {
    it('busca el token por hash dentro del negocio activo', async () => {
      prisma.tokenCalificacion.findFirst.mockResolvedValue(null);

      await repository.obtenerTokenPorHash('hash');

      expect(prisma.tokenCalificacion.findFirst).toHaveBeenCalledWith({
        where: { tokenHash: 'hash', negocioId: 1 },
        select: expect.objectContaining({
          id: true,
          reservaId: true,
          tokenHash: true,
          expiraEn: true,
          usadoEn: true,
          enviadaEn: true,
        }),
      });
    });

    it('crea el token con el negocio del contexto', async () => {
      prisma.tokenCalificacion.create.mockResolvedValue({ id: 9 });
      const expiraEn = new Date('2027-01-01T00:00:00.000Z');

      await repository.crearToken({
        reservaId: 42,
        tokenHash: 'hash',
        expiraEn,
      });

      expect(prisma.tokenCalificacion.create).toHaveBeenCalledWith({
        data: {
          negocioId: 1,
          reservaId: 42,
          tokenHash: 'hash',
          expiraEn,
        },
        select: expect.any(Object),
      });
    });

    it('rota el token invalidando el estado de envío', async () => {
      prisma.tokenCalificacion.update.mockResolvedValue({ id: 9 });
      const expiraEn = new Date('2027-01-01T00:00:00.000Z');

      await repository.rotarToken(9, 'nuevo-hash', expiraEn);

      expect(prisma.tokenCalificacion.update).toHaveBeenCalledWith({
        where: { id: 9, negocioId: 1 },
        data: {
          tokenHash: 'nuevo-hash',
          expiraEn,
          usadoEn: null,
          enviadaEn: null,
        },
        select: expect.any(Object),
      });
    });
  });

  describe('registrar', () => {
    const datos = {
      reservaId: 42,
      clienteId: 7,
      barberoId: 3,
      servicioId: 2,
      estrellas: 5,
      comentario: 'Excelente',
    };

    it('consume el token y crea la valoración en la misma transacción', async () => {
      prisma.tokenCalificacion.updateMany.mockResolvedValue({ count: 1 });
      prisma.calificacionServicio.create.mockResolvedValue({ id: 11 });

      const resultado = await repository.registrar(datos, 9);

      expect(prisma.tokenCalificacion.updateMany).toHaveBeenCalledWith({
        where: {
          id: 9,
          negocioId: 1,
          usadoEn: null,
          expiraEn: { gt: expect.any(Date) },
        },
        data: { usadoEn: expect.any(Date) },
      });
      expect(prisma.calificacionServicio.create).toHaveBeenCalledWith({
        data: {
          negocioId: 1,
          reservaId: 42,
          clienteId: 7,
          barberoId: 3,
          servicioId: 2,
          estrellas: 5,
          comentario: 'Excelente',
        },
        select: expect.any(Object),
      });
      expect(resultado).toEqual({ id: 11 });
    });

    it('rechaza con 409 si el token ya se consumió (concurrencia)', async () => {
      prisma.tokenCalificacion.updateMany.mockResolvedValue({ count: 0 });

      await expect(repository.registrar(datos, 9)).rejects.toThrow(
        new ConflictException(MENSAJE_TOKEN_NO_DISPONIBLE),
      );
      expect(prisma.calificacionServicio.create).not.toHaveBeenCalled();
    });

    it('traduce P2002 (índice único de reserva) a 409', async () => {
      prisma.tokenCalificacion.updateMany.mockResolvedValue({ count: 1 });
      prisma.calificacionServicio.create.mockRejectedValue(
        Object.assign(new Error('Duplicate'), { code: 'P2002' }),
      );

      await expect(repository.registrar(datos, 9)).rejects.toThrow(
        new ConflictException(MENSAJE_YA_CALIFICADA),
      );
    });

    it('registra sin token (no consume ninguno)', async () => {
      prisma.calificacionServicio.create.mockResolvedValue({ id: 11 });

      await repository.registrar(datos);

      expect(prisma.tokenCalificacion.updateMany).not.toHaveBeenCalled();
      expect(prisma.calificacionServicio.create).toHaveBeenCalled();
    });
  });

  describe('listar', () => {
    it('pagina, ordena y filtra dentro del negocio', async () => {
      prisma.calificacionServicio.findMany.mockResolvedValue([filaDetalle]);
      prisma.calificacionServicio.count.mockResolvedValue(21);

      const resultado = await repository.listar({
        barberoId: 3,
        servicioId: 2,
        estrellas: 5,
        desde: '2026-11-01',
        hasta: '2026-11-30',
        pagina: 2,
        porPagina: 10,
        ordenarPor: 'estrellas',
        orden: 'asc',
      });

      expect(prisma.calificacionServicio.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            barberoId: 3,
            servicioId: 2,
            estrellas: 5,
            creadoEn: {
              gte: new Date('2026-11-01T00:00:00.000Z'),
              lte: new Date('2026-11-30T23:59:59.999Z'),
            },
            negocioId: 1,
          },
          skip: 10,
          take: 10,
          orderBy: [{ estrellas: 'asc' }, { id: 'asc' }],
        }),
      );
      expect(resultado.total).toBe(21);
      expect(resultado.datos[0]).toEqual({
        id: 11,
        reservaId: 42,
        clienteId: 7,
        barberoId: 3,
        servicioId: 2,
        estrellas: 5,
        comentario: 'Excelente',
        creadoEn: filaDetalle.creadoEn,
        cliente: { id: 7, nombre: 'Ana', apellido: 'Gómez' },
        barbero: { id: 3, nombre: 'Carlos', apellido: 'Pérez' },
        servicio: { id: 2, nombre: 'Corte clásico' },
        reserva: {
          date: new Date('2026-11-20T00:00:00.000Z'),
          startTime: '15:30',
        },
      });
    });
  });

  describe('estadísticas', () => {
    it('agrupa estrellas y cuenta reservas completadas calificadas y pendientes', async () => {
      prisma.calificacionServicio.groupBy.mockResolvedValue([
        { estrellas: 5, _count: { _all: 3 } },
      ]);
      prisma.calificacionServicio.count.mockResolvedValue(3);
      prisma.reservation.count
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(5);

      const resultado = await repository.obtenerEstadisticasGenerales({
        desde: '2026-11-01',
        hasta: '2026-11-30',
      });

      expect(resultado).toEqual({
        filas: [{ estrellas: 5, total: 3 }],
        totalValoraciones: 3,
        reservasCalificadas: 3,
        reservasPendientes: 5,
      });
      expect(prisma.reservation.count).toHaveBeenNthCalledWith(1, {
        where: expect.objectContaining({
          negocioId: 1,
          status: ReservationStatus.COMPLETED,
          calificacion: { isNot: null },
        }),
      });
      expect(prisma.reservation.count).toHaveBeenNthCalledWith(2, {
        where: expect.objectContaining({
          negocioId: 1,
          status: ReservationStatus.COMPLETED,
          calificacion: { is: null },
        }),
      });
    });

    it('resuelve los nombres de barberos con una sola consulta (sin N+1)', async () => {
      prisma.calificacionServicio.groupBy.mockResolvedValue([
        { barberoId: 3, estrellas: 5, _count: { _all: 2 } },
        { barberoId: 3, estrellas: 4, _count: { _all: 1 } },
      ]);
      prisma.barbero.findMany.mockResolvedValue([
        { id: 3, usuario: { nombre: 'Carlos', apellido: 'Pérez' } },
      ]);

      const resultado = await repository.obtenerGruposPorBarbero({});

      expect(prisma.barbero.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.barbero.findMany).toHaveBeenCalledWith({
        where: { id: { in: [3] }, negocioId: 1 },
        select: {
          id: true,
          usuario: { select: { nombre: true, apellido: true } },
        },
      });
      expect(resultado.filas).toEqual([
        { clave: 3, estrellas: 5, total: 2 },
        { clave: 3, estrellas: 4, total: 1 },
      ]);
    });
  });
});
