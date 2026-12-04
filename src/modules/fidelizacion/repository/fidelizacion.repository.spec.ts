import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  EstadoRecompensa,
  EstadoTarjetaFidelizacion,
} from '../../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';
import { FidelizacionRepository } from './fidelizacion.repository';

describe('FidelizacionRepository', () => {
  let repository: FidelizacionRepository;

  const tx = {
    $queryRaw: jest.fn(),
    tarjetaFidelizacion: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    insignia: { create: jest.fn() },
    recompensa: { create: jest.fn() },
  };

  const prisma = {
    $transaction: jest.fn(),
    tarjetaFidelizacion: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    recompensa: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
    },
    cliente: { findMany: jest.fn() },
    reservation: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  const aislamiento = {
    negocioIdRequerido: jest.fn(),
    filtroLectura: jest.fn(),
  };

  const tarjeta = (over: Record<string, unknown> = {}) => ({
    id: 5,
    negocioId: 1,
    clienteId: 7,
    ciclo: 1,
    insignias: 4,
    estado: EstadoTarjetaFidelizacion.ACTIVA,
    completadaEn: null,
    ...over,
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FidelizacionRepository,
        { provide: PrismaService, useValue: prisma },
        { provide: NegocioAislamientoService, useValue: aislamiento },
      ],
    }).compile();

    repository = module.get<FidelizacionRepository>(FidelizacionRepository);

    jest.clearAllMocks();
    aislamiento.negocioIdRequerido.mockReturnValue(1);
    aislamiento.filtroLectura.mockImplementation(
      (where: Record<string, unknown>) => ({ ...where, negocioId: 1 }),
    );
    prisma.$transaction.mockImplementation(
      (callback: (cliente: typeof tx) => unknown) => callback(tx),
    );
    tx.$queryRaw.mockResolvedValue(undefined);
    tx.insignia.create.mockResolvedValue({ id: 1 });
  });

  describe('asegurarTarjeta', () => {
    it('conserva la tarjeta existente y no crea otra (HU-01)', async () => {
      prisma.tarjetaFidelizacion.findFirst.mockResolvedValue(tarjeta());

      const resultado = await repository.asegurarTarjeta(7);

      expect(resultado.id).toBe(5);
      expect(prisma.tarjetaFidelizacion.create).not.toHaveBeenCalled();
    });

    it('crea el primer ciclo si el cliente no tiene tarjeta', async () => {
      prisma.tarjetaFidelizacion.findFirst.mockResolvedValue(null);
      prisma.tarjetaFidelizacion.create.mockResolvedValue(
        tarjeta({ ciclo: 1 }),
      );

      await repository.asegurarTarjeta(7);

      expect(prisma.tarjetaFidelizacion.create).toHaveBeenCalledWith({
        data: { negocioId: 1, clienteId: 7, ciclo: 1 },
      });
    });

    it('relee la tarjeta si dos altas simultáneas chocan (P2002)', async () => {
      prisma.tarjetaFidelizacion.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(tarjeta());
      prisma.tarjetaFidelizacion.create.mockRejectedValue({ code: 'P2002' });

      const resultado = await repository.asegurarTarjeta(7);

      expect(resultado.id).toBe(5);
    });
  });

  describe('acreditar', () => {
    it('otorga una insignia y suma al contador del ciclo', async () => {
      tx.tarjetaFidelizacion.findFirst.mockResolvedValue(tarjeta());
      tx.tarjetaFidelizacion.update.mockResolvedValue(
        tarjeta({ insignias: 5 }),
      );

      const resultado = await repository.acreditar(7, 42, 10, [
        { posicion: 10, descripcion: 'Corte gratis' },
      ]);

      expect(resultado).toEqual({
        acreditada: true,
        recompensasDesbloqueadas: [],
      });
      expect(tx.insignia.create).toHaveBeenCalledWith({
        data: { negocioId: 1, clienteId: 7, reservaId: 42, tarjetaId: 5 },
      });
      expect(tx.recompensa.create).not.toHaveBeenCalled();
      expect(tx.tarjetaFidelizacion.create).not.toHaveBeenCalled();
    });

    it('al llegar a la meta cierra el ciclo, emite la recompensa y abre el siguiente', async () => {
      tx.tarjetaFidelizacion.findFirst.mockResolvedValue(
        tarjeta({ insignias: 9 }),
      );
      tx.tarjetaFidelizacion.update
        .mockResolvedValueOnce(tarjeta({ insignias: 10 }))
        .mockResolvedValueOnce(
          tarjeta({
            insignias: 10,
            estado: EstadoTarjetaFidelizacion.COMPLETADA,
          }),
        );

      const recompensaCreada = {
        id: 9,
        ciclo: 1,
        posicion: 10,
        descripcion: 'Corte gratis',
        estado: 'DISPONIBLE',
        emitidaEn: new Date('2026-12-03T15:00:00.000Z'),
        canjeadaEn: null,
      };
      tx.recompensa.create.mockResolvedValue(recompensaCreada);

      const resultado = await repository.acreditar(7, 42, 10, [
        { posicion: 10, descripcion: 'Corte gratis' },
      ]);

      expect(resultado).toEqual({
        acreditada: true,
        recompensasDesbloqueadas: [recompensaCreada],
      });
      expect(tx.tarjetaFidelizacion.update).toHaveBeenNthCalledWith(2, {
        where: { id: 5 },
        data: {
          insignias: 10,
          estado: EstadoTarjetaFidelizacion.COMPLETADA,
          completadaEn: expect.any(Date) as Date,
        },
      });
      expect(tx.recompensa.create).toHaveBeenCalledWith({
        data: {
          negocioId: 1,
          tarjetaId: 5,
          clienteId: 7,
          ciclo: 1,
          posicion: 10,
          descripcion: 'Corte gratis',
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
      expect(tx.tarjetaFidelizacion.create).toHaveBeenCalledWith({
        data: { negocioId: 1, clienteId: 7, ciclo: 2 },
      });
    });

    it('no duplica la insignia si la reserva ya estaba acreditada (P2002)', async () => {
      tx.tarjetaFidelizacion.findFirst.mockResolvedValue(tarjeta());
      tx.insignia.create.mockRejectedValue({ code: 'P2002' });

      const resultado = await repository.acreditar(7, 42, 10, [
        { posicion: 10, descripcion: 'Corte gratis' },
      ]);

      expect(resultado).toEqual({
        acreditada: false,
        recompensasDesbloqueadas: [],
      });
      expect(tx.tarjetaFidelizacion.update).not.toHaveBeenCalled();
      expect(tx.recompensa.create).not.toHaveBeenCalled();
    });

    it('emite recompensa en hito intermedio sin cerrar la tarjeta antes de la meta', async () => {
      tx.tarjetaFidelizacion.findFirst.mockResolvedValue(
        tarjeta({ insignias: 2 }),
      );
      tx.tarjetaFidelizacion.update.mockResolvedValue(
        tarjeta({ insignias: 3 }),
      );
      const recompensaHito = {
        id: 15,
        ciclo: 1,
        posicion: 3,
        descripcion: 'Bebida gratis',
        estado: 'DISPONIBLE',
        emitidaEn: new Date('2026-12-03T15:00:00.000Z'),
        canjeadaEn: null,
      };
      tx.recompensa.create.mockResolvedValue(recompensaHito);

      const resultado = await repository.acreditar(7, 42, 10, [
        { posicion: 3, descripcion: 'Bebida gratis' },
        { posicion: 10, descripcion: 'Corte gratis' },
      ]);

      expect(resultado).toEqual({
        acreditada: true,
        recompensasDesbloqueadas: [recompensaHito],
      });
      expect(tx.tarjetaFidelizacion.create).not.toHaveBeenCalled();
    });

    it('relanza errores distintos de P2002 al acreditar', async () => {
      tx.tarjetaFidelizacion.findFirst.mockResolvedValue(tarjeta());
      tx.insignia.create.mockRejectedValue(new Error('DB caída'));

      await expect(repository.acreditar(7, 42, 10, [])).rejects.toThrow(
        'DB caída',
      );
    });
  });

  describe('buscarClientePorTermino', () => {
    it('retorna null cuando el término está vacío o no tiene dígitos', async () => {
      expect(await repository.buscarClientePorTermino('   ')).toBeNull();
      expect(await repository.buscarClientePorTermino('abc')).toBeNull();
    });

    it('prioriza coincidencia exacta al buscar por correo', async () => {
      prisma.cliente.findMany.mockResolvedValue([
        {
          id: 10,
          nombre: 'Otro',
          apellido: null,
          telefono: null,
          email: 'ana2@correo.com',
        },
        {
          id: 11,
          nombre: 'Ana',
          apellido: 'López',
          telefono: '3001112233',
          email: 'Ana@Correo.com',
        },
      ]);

      const res = await repository.buscarClientePorTermino(' ana@correo.com ');

      expect(res?.id).toBe(11);
    });

    it('busca por teléfono normalizado usando sufijo de 7 dígitos', async () => {
      prisma.cliente.findMany.mockResolvedValue([
        {
          id: 22,
          nombre: 'Carlos',
          apellido: 'Ruiz',
          telefono: '+57 300 999 8877',
          email: null,
        },
      ]);

      const res = await repository.buscarClientePorTermino('300-999-8877');

      expect(res?.id).toBe(22);
      expect(prisma.cliente.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([{ telefono: { contains: '9998877' } }]),
          }),
        }),
      );
    });

    it('retorna null si no hay coincidencias por teléfono', async () => {
      prisma.cliente.findMany.mockResolvedValue([]);

      expect(await repository.buscarClientePorTermino('3001234567')).toBeNull();
    });
  });

  describe('canjearRecompensa', () => {
    const baseRecompensa = {
      id: 15,
      ciclo: 1,
      posicion: 3,
      descripcion: 'Bebida gratis',
      estado: EstadoRecompensa.DISPONIBLE,
      emitidaEn: new Date('2026-12-03T10:00:00.000Z'),
      canjeadaEn: null,
    };

    it('lanza NotFoundException si no existe la recompensa', async () => {
      prisma.recompensa.findFirst.mockResolvedValue(null);

      await expect(repository.canjearRecompensa(99)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('lanza ConflictException si ya fue canjeada', async () => {
      prisma.recompensa.findFirst.mockResolvedValue({
        ...baseRecompensa,
        estado: EstadoRecompensa.CANJEADA,
      });

      await expect(repository.canjearRecompensa(15)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('lanza ConflictException si cambia de estado concurrentemente', async () => {
      prisma.recompensa.findFirst.mockResolvedValue(baseRecompensa);
      prisma.recompensa.updateMany.mockResolvedValue({ count: 0 });

      await expect(repository.canjearRecompensa(15)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('marca como CANJEADA y devuelve la recompensa actualizada', async () => {
      prisma.recompensa.findFirst.mockResolvedValue(baseRecompensa);
      prisma.recompensa.updateMany.mockResolvedValue({ count: 1 });

      const res = await repository.canjearRecompensa(15);

      expect(res.estado).toBe(EstadoRecompensa.CANJEADA);
      expect(res.canjeadaEn).toBeInstanceOf(Date);
    });
  });

  describe('vincularReserva', () => {
    it('consulta y actualiza el clienteId de la reserva dentro del negocio', async () => {
      prisma.reservation.findFirst.mockResolvedValue({
        id: 80,
        clienteId: 5,
        status: 'COMPLETED',
        gestionTokenHash: 'hash',
      });
      prisma.reservation.updateMany.mockResolvedValue({ count: 1 });

      const reserva = await repository.obtenerReservaParaVincular(80);
      await repository.vincularReservaACliente(80, 99);

      expect(reserva?.id).toBe(80);
      expect(prisma.reservation.updateMany).toHaveBeenCalledWith({
        where: { id: 80, negocioId: 1 },
        data: { clienteId: 99 },
      });
    });
  });
});
