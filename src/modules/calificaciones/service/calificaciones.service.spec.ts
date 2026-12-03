import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import {
  CalificacionesRepository,
  type ReservaCalificable,
} from '../repository/calificaciones.repository';
import { CalificacionTokenService } from './calificacion-token.service';
import {
  CalificacionesService,
  MENSAJE_CALIFICACION_NO_ENCONTRADA,
  MENSAJE_INVITACION_INVALIDA,
  MENSAJE_RANGO_INVALIDO,
  MENSAJE_RESERVA_NO_COMPLETADA,
} from './calificaciones.service';

const TOKEN = 'a'.repeat(64);
const HASH = 'hash-del-token';

const reservaBase: ReservaCalificable = {
  id: 42,
  clienteId: 7,
  barberoId: 3,
  servicioId: 2,
  status: ReservationStatus.COMPLETED,
  date: new Date('2026-11-20T00:00:00.000Z'),
  startTime: '15:30',
  cliente: { nombre: 'Ana', apellido: 'Gómez', email: 'ana@example.com' },
  servicio: { nombre: 'Corte clásico' },
  barbero: { usuario: { nombre: 'Carlos', apellido: 'Pérez' } },
  negocio: { nombre: 'Barbería Elite VIP', slug: 'elite' },
};

const tokenBase = {
  id: 9,
  reservaId: 42,
  tokenHash: HASH,
  expiraEn: new Date('2027-01-01T00:00:00.000Z'),
  usadoEn: null as Date | null,
  enviadaEn: null as Date | null,
};

const calificacionBase = {
  id: 11,
  reservaId: 42,
  clienteId: 7,
  barberoId: 3,
  servicioId: 2,
  estrellas: 5,
  comentario: 'Excelente atención.',
  creadoEn: new Date('2026-12-03T15:04:05.000Z'),
};

describe('CalificacionesService', () => {
  let service: CalificacionesService;

  const repository = {
    obtenerTokenPorHash: jest.fn(),
    obtenerTokenPorReserva: jest.fn(),
    crearToken: jest.fn(),
    rotarToken: jest.fn(),
    marcarInvitacionEnviada: jest.fn(),
    obtenerReservaParaCalificar: jest.fn(),
    existeCalificacionDeReserva: jest.fn(),
    registrar: jest.fn(),
    listar: jest.fn(),
    obtenerPorId: jest.fn(),
    obtenerEstadisticasGenerales: jest.fn(),
    obtenerGruposPorBarbero: jest.fn(),
    obtenerGruposPorServicio: jest.fn(),
  };

  const tokenService = {
    hashearToken: jest.fn(() => HASH),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CalificacionesService,
        { provide: CalificacionesRepository, useValue: repository },
        { provide: CalificacionTokenService, useValue: tokenService },
      ],
    }).compile();

    service = module.get<CalificacionesService>(CalificacionesService);
    jest.clearAllMocks();

    repository.obtenerTokenPorHash.mockResolvedValue(tokenBase);
    repository.obtenerReservaParaCalificar.mockResolvedValue(reservaBase);
    repository.existeCalificacionDeReserva.mockResolvedValue(false);
    repository.registrar.mockResolvedValue(calificacionBase);
  });

  describe('validarInvitacion', () => {
    it('devuelve los datos mínimos de la reserva sin datos personales', async () => {
      const resultado = await service.validarInvitacion(TOKEN);

      expect(tokenService.hashearToken).toHaveBeenCalledWith(TOKEN);
      expect(repository.obtenerTokenPorHash).toHaveBeenCalledWith(HASH);
      expect(resultado).toEqual({
        valido: true,
        reserva: {
          fecha: '2026-11-20',
          horaInicio: '15:30',
          servicio: 'Corte clásico',
          barbero: 'Carlos Pérez',
          negocio: 'Barbería Elite VIP',
        },
        expiraEn: tokenBase.expiraEn,
        estrellasMaximas: 5,
      });
      expect(resultado.reserva).not.toHaveProperty('cliente');
      expect(resultado.reserva).not.toHaveProperty('email');
    });

    it('rechaza un token inexistente con 400', async () => {
      repository.obtenerTokenPorHash.mockResolvedValue(null);

      await expect(service.validarInvitacion(TOKEN)).rejects.toThrow(
        new BadRequestException(MENSAJE_INVITACION_INVALIDA),
      );
    });

    it('rechaza un token vencido con 400', async () => {
      repository.obtenerTokenPorHash.mockResolvedValue({
        ...tokenBase,
        expiraEn: new Date(Date.now() - 1_000),
      });

      await expect(service.validarInvitacion(TOKEN)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rechaza un token ya usado con 409', async () => {
      repository.obtenerTokenPorHash.mockResolvedValue({
        ...tokenBase,
        usadoEn: new Date(),
      });

      await expect(service.validarInvitacion(TOKEN)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('rechaza una reserva inexistente', async () => {
      repository.obtenerReservaParaCalificar.mockResolvedValue(null);

      await expect(service.validarInvitacion(TOKEN)).rejects.toThrow(
        new BadRequestException(MENSAJE_RESERVA_NO_COMPLETADA),
      );
    });

    it('rechaza una reserva que no está COMPLETED', async () => {
      repository.obtenerReservaParaCalificar.mockResolvedValue({
        ...reservaBase,
        status: ReservationStatus.PENDING,
      });

      await expect(service.validarInvitacion(TOKEN)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rechaza una reserva ya calificada con 409', async () => {
      repository.existeCalificacionDeReserva.mockResolvedValue(true);

      await expect(service.validarInvitacion(TOKEN)).rejects.toThrow(
        new ConflictException('La reserva ya fue calificada'),
      );
    });
  });

  describe('registrarCalificacion', () => {
    it('deriva los IDs del token, nunca del cuerpo', async () => {
      const resultado = await service.registrarCalificacion(TOKEN, {
        estrellas: 5,
        comentario: 'Excelente atención.',
      });

      expect(repository.registrar).toHaveBeenCalledWith(
        {
          reservaId: 42,
          clienteId: 7,
          barberoId: 3,
          servicioId: 2,
          estrellas: 5,
          comentario: 'Excelente atención.',
        },
        9,
      );
      expect(resultado).toEqual({
        id: 11,
        reservaId: 42,
        estrellas: 5,
        comentario: 'Excelente atención.',
        creadoEn: calificacionBase.creadoEn,
      });
    });

    it('registra sin comentario cuando no se envía', async () => {
      repository.registrar.mockResolvedValue({
        ...calificacionBase,
        comentario: null,
      });

      await service.registrarCalificacion(TOKEN, { estrellas: 4 });

      expect(repository.registrar).toHaveBeenCalledWith(
        expect.objectContaining({ comentario: null, estrellas: 4 }),
        9,
      );
    });

    it('no registra si el token es inválido', async () => {
      repository.obtenerTokenPorHash.mockResolvedValue(null);

      await expect(
        service.registrarCalificacion(TOKEN, { estrellas: 5 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.registrar).not.toHaveBeenCalled();
    });

    it('no registra si el token ya se usó', async () => {
      repository.obtenerTokenPorHash.mockResolvedValue({
        ...tokenBase,
        usadoEn: new Date(),
      });

      await expect(
        service.registrarCalificacion(TOKEN, { estrellas: 5 }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repository.registrar).not.toHaveBeenCalled();
    });
  });

  describe('consultas administrativas', () => {
    const detalle = {
      ...calificacionBase,
      cliente: { id: 7, nombre: 'Ana', apellido: 'Gómez' },
      barbero: { id: 3, nombre: 'Carlos', apellido: 'Pérez' },
      servicio: { id: 2, nombre: 'Corte clásico' },
      reserva: {
        date: new Date('2026-11-20T00:00:00.000Z'),
        startTime: '15:30',
      },
    };

    it('lista con paginación y formato de fecha', async () => {
      repository.listar.mockResolvedValue({ datos: [detalle], total: 21 });

      const resultado = await service.listar({
        pagina: 2,
        porPagina: 10,
        ordenarPor: 'creadoEn',
        orden: 'desc',
      });

      expect(resultado.paginacion).toEqual({
        pagina: 2,
        porPagina: 10,
        total: 21,
        totalPaginas: 3,
      });
      expect(resultado.datos[0].reserva).toEqual({
        fecha: '2026-11-20',
        horaInicio: '15:30',
      });
    });

    it('calcula cero páginas cuando no hay resultados', async () => {
      repository.listar.mockResolvedValue({ datos: [], total: 0 });

      const resultado = await service.listar({
        pagina: 1,
        porPagina: 20,
        ordenarPor: 'creadoEn',
        orden: 'desc',
      });

      expect(resultado.paginacion.totalPaginas).toBe(0);
    });

    it('rechaza un rango de fechas invertido', async () => {
      await expect(
        service.listar({
          desde: '2026-12-31',
          hasta: '2026-01-01',
          pagina: 1,
          porPagina: 20,
          ordenarPor: 'creadoEn',
          orden: 'desc',
        }),
      ).rejects.toThrow(new BadRequestException(MENSAJE_RANGO_INVALIDO));
    });

    it('devuelve 404 si la calificación no existe', async () => {
      repository.obtenerPorId.mockResolvedValue(null);

      await expect(service.obtenerPorId(999)).rejects.toThrow(
        new NotFoundException(MENSAJE_CALIFICACION_NO_ENCONTRADA),
      );
    });
  });

  describe('estadísticas', () => {
    it('generales con datos: promedio, distribución y participación', async () => {
      repository.obtenerEstadisticasGenerales.mockResolvedValue({
        filas: [
          { estrellas: 3, total: 2 },
          { estrellas: 5, total: 3 },
        ],
        totalValoraciones: 5,
        reservasCalificadas: 5,
        reservasPendientes: 5,
      });

      const resultado = await service.obtenerEstadisticasGenerales({});

      expect(resultado.promedio).toBe(4.2);
      expect(resultado.distribucion).toEqual({
        estrellas1: 0,
        estrellas2: 0,
        estrellas3: 2,
        estrellas4: 0,
        estrellas5: 3,
      });
      expect(resultado.reservasCompletadas).toBe(10);
      expect(resultado.participacionClientes).toBe(50);
    });

    it('generales sin datos: promedio null y participación 0', async () => {
      repository.obtenerEstadisticasGenerales.mockResolvedValue({
        filas: [],
        totalValoraciones: 0,
        reservasCalificadas: 0,
        reservasPendientes: 0,
      });

      const resultado = await service.obtenerEstadisticasGenerales({});

      expect(resultado.promedio).toBeNull();
      expect(resultado.totalValoraciones).toBe(0);
      expect(resultado.participacionClientes).toBe(0);
      expect(resultado.distribucion.estrellas5).toBe(0);
    });

    it('por barbero: agrupa filas y ordena por promedio', async () => {
      repository.obtenerGruposPorBarbero.mockResolvedValue({
        filas: [
          { clave: 3, estrellas: 5, total: 2 },
          { clave: 3, estrellas: 4, total: 1 },
          { clave: 9, estrellas: 3, total: 1 },
        ],
        barberos: [
          { id: 3, usuario: { nombre: 'Carlos', apellido: 'Pérez' } },
          { id: 9, usuario: { nombre: 'Luis', apellido: null } },
        ],
      });

      const resultado = await service.obtenerEstadisticasBarberos({});

      expect(resultado.datos).toHaveLength(2);
      expect(resultado.datos[0]).toEqual(
        expect.objectContaining({
          barberoId: 3,
          nombre: 'Carlos',
          promedio: 4.67,
          totalValoraciones: 3,
        }),
      );
      expect(resultado.datos[1].barberoId).toBe(9);
    });

    it('por servicio: agrupa filas y usa el nombre del catálogo', async () => {
      repository.obtenerGruposPorServicio.mockResolvedValue({
        filas: [{ clave: 2, estrellas: 5, total: 4 }],
        servicios: [{ id: 2, nombre: 'Corte clásico' }],
      });

      const resultado = await service.obtenerEstadisticasServicios({});

      expect(resultado.datos).toEqual([
        {
          servicioId: 2,
          nombre: 'Corte clásico',
          promedio: 5,
          totalValoraciones: 4,
          distribucion: {
            estrellas1: 0,
            estrellas2: 0,
            estrellas3: 0,
            estrellas4: 0,
            estrellas5: 4,
          },
        },
      ]);
    });
  });
});
