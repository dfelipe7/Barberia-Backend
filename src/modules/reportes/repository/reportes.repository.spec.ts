import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';
import { ReportesRepository } from './reportes.repository';

describe('ReportesRepository', () => {
  let repository: ReportesRepository;

  const prisma = {
    reservation: {
      groupBy: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    barbero: { findMany: jest.fn(), findFirst: jest.fn() },
    pagoComision: { create: jest.fn() },
  };
  const aislamiento = {
    filtroLectura: jest.fn(),
    filtroEscritura: jest.fn(),
    negocioIdRequerido: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportesRepository,
        { provide: PrismaService, useValue: prisma },
        { provide: NegocioAislamientoService, useValue: aislamiento },
      ],
    }).compile();

    repository = module.get<ReportesRepository>(ReportesRepository);
    jest.clearAllMocks();
    aislamiento.filtroLectura.mockImplementation(
      (where: Record<string, unknown>) => ({ ...where, negocioId: 1 }),
    );
    aislamiento.filtroEscritura.mockImplementation(
      (where: Record<string, unknown>) => ({ ...where, negocioId: 1 }),
    );
    aislamiento.negocioIdRequerido.mockReturnValue(1);
  });

  it('filtra por negocio, estado COMPLETED y rango de fechas', async () => {
    prisma.reservation.groupBy.mockResolvedValue([]);
    prisma.barbero.findMany.mockResolvedValue([]);

    await repository.listarIngresos({
      desde: '2026-11-01',
      hasta: '2026-11-30',
      barberoId: 3,
    });

    expect(prisma.reservation.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          negocioId: 1,
          status: ReservationStatus.COMPLETED,
          barberoId: 3,
          date: {
            gte: new Date('2026-11-01T00:00:00.000Z'),
            lte: new Date('2026-11-30T00:00:00.000Z'),
          },
        },
      }),
    );
  });

  it('no aplica take cuando se pide el detalle completo para comisiones', async () => {
    prisma.reservation.findMany.mockResolvedValue([]);

    await repository.listarReservasCompletadas({});

    expect(prisma.reservation.findMany).toHaveBeenCalledWith(
      expect.not.objectContaining({ take: expect.anything() }),
    );
  });

  describe('registrarPago', () => {
    const reserva = (over: Record<string, unknown> = {}) => ({
      id: 42,
      status: ReservationStatus.COMPLETED,
      barberoId: 3,
      precioReservado: 50000,
      porcentajeComisionReserva: 40,
      barbero: { porcentajeComision: 50 },
      ...over,
    });

    it('calcula el monto con el snapshot y lo persiste en el negocio activo', async () => {
      prisma.reservation.findFirst.mockResolvedValue(reserva());
      prisma.pagoComision.create.mockResolvedValue({
        reservaId: 42,
        barberoId: 3,
        monto: 20000,
        pagadoEn: new Date(),
      });

      const pago = await repository.registrarPago(42);

      expect(prisma.pagoComision.create).toHaveBeenCalledWith({
        data: { negocioId: 1, reservaId: 42, barberoId: 3, monto: 20000 },
        select: {
          reservaId: true,
          barberoId: true,
          monto: true,
          pagadoEn: true,
        },
      });
      expect(pago.monto).toBe(20000);
    });

    it('usa el porcentaje vigente si la reserva es histórica', async () => {
      prisma.reservation.findFirst.mockResolvedValue(
        reserva({ porcentajeComisionReserva: null }),
      );
      prisma.pagoComision.create.mockResolvedValue({ monto: 25000 });

      await repository.registrarPago(42);

      expect(prisma.pagoComision.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ monto: 25000 }),
        }),
      );
    });

    it('rechaza reservas inexistentes y no completadas', async () => {
      prisma.reservation.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(
          reserva({ status: ReservationStatus.CANCELLED }),
        );

      await expect(repository.registrarPago(999)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(repository.registrarPago(42)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(prisma.pagoComision.create).not.toHaveBeenCalled();
    });

    it('rechaza un segundo pago de la misma reserva (P2002)', async () => {
      prisma.reservation.findFirst.mockResolvedValue(reserva());
      prisma.pagoComision.create.mockRejectedValue({ code: 'P2002' });

      await expect(repository.registrarPago(42)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });
});
