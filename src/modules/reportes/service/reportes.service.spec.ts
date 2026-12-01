import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ReportesRepository } from '../repository/reportes.repository';
import { ReportesService } from './reportes.service';

describe('ReportesService', () => {
  let service: ReportesService;

  const repository = {
    listarIngresos: jest.fn(),
    listarReservasCompletadas: jest.fn(),
    obtenerBarberoIdPorUsuario: jest.fn(),
    registrarPago: jest.fn(),
  };

  const reserva = (over: Record<string, unknown> = {}) => ({
    id: 42,
    date: new Date('2026-11-20T00:00:00.000Z'),
    startTime: '14:00',
    precioReservado: 50000,
    porcentajeComisionReserva: 40,
    barberoId: 3,
    servicio: { nombre: 'Corte de cabello' },
    barbero: {
      porcentajeComision: 50,
      usuario: { nombre: 'Carlos', apellido: 'Gómez' },
    },
    pagoComision: null,
    ...over,
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportesService,
        { provide: ReportesRepository, useValue: repository },
      ],
    }).compile();

    service = module.get<ReportesService>(ReportesService);
    jest.clearAllMocks();
  });

  describe('obtenerIngresos (HU-01/HU-02/HU-03)', () => {
    it('suma los ingresos y desglosa por barbero', async () => {
      repository.listarIngresos.mockResolvedValue({
        grupos: [
          { barberoId: 3, ingresos: 100000, reservas: 2 },
          { barberoId: 5, ingresos: 50000, reservas: 1 },
        ],
        barberos: [
          { id: 3, usuario: { nombre: 'Carlos', apellido: 'Gómez' } },
          { id: 5, usuario: { nombre: 'Ana', apellido: null } },
        ],
      });

      const resultado = await service.obtenerIngresos({
        desde: '2026-11-01',
        hasta: '2026-11-30',
      });

      expect(resultado).toMatchObject({
        moneda: 'COP',
        totalIngresos: 150000,
        totalReservas: 3,
        porBarbero: [
          { barberoId: 3, nombre: 'Carlos Gómez', ingresos: 100000 },
          { barberoId: 5, nombre: 'Ana', ingresos: 50000 },
        ],
      });
    });

    it('rechaza un rango invertido', async () => {
      await expect(
        service.obtenerIngresos({ desde: '2026-11-30', hasta: '2026-11-01' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.listarIngresos).not.toHaveBeenCalled();
    });
  });

  describe('obtenerServicios (HU-04)', () => {
    it('impide que un barbero consulte los servicios de otro', async () => {
      repository.obtenerBarberoIdPorUsuario.mockResolvedValue(3);

      await expect(
        service.obtenerServicios({ barberoId: 5 }, { id: 9 }, ['BARBERO']),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repository.listarReservasCompletadas).not.toHaveBeenCalled();
    });

    it('el barbero ve solo sus reservas y el administrador ve todas', async () => {
      repository.obtenerBarberoIdPorUsuario.mockResolvedValue(3);
      repository.listarReservasCompletadas.mockResolvedValue([reserva()]);

      const propio = await service.obtenerServicios(
        { limite: 10 },
        { sub: '9' },
        ['BARBERO'],
      );
      expect(repository.listarReservasCompletadas).toHaveBeenCalledWith(
        { limite: 10, barberoId: 3 },
        10,
      );
      expect(propio.servicios[0]).toMatchObject({
        reservaId: 42,
        estadoComision: 'PENDIENTE',
        precio: 50000,
      });

      await service.obtenerServicios({}, { id: 1 }, ['ADMINISTRADOR']);
      expect(repository.listarReservasCompletadas).toHaveBeenLastCalledWith(
        { barberoId: undefined },
        50,
      );
    });
  });

  describe('obtenerComisiones (HU-05/HU-06/HU-07)', () => {
    it('usa el snapshot, calcula caja neta y lista pendientes', async () => {
      repository.listarReservasCompletadas.mockResolvedValue([
        reserva(),
        reserva({
          id: 43,
          pagoComision: { monto: 20000, pagadoEn: new Date() },
        }),
      ]);

      const resultado = await service.obtenerComisiones({});

      expect(resultado).toMatchObject({
        moneda: 'COP',
        totalIngresos: 100000,
        totalComisiones: 40000,
        cajaNeta: 60000,
        totalPagado: 20000,
        totalPendiente: 20000,
      });
      expect(resultado.porBarbero[0]).toMatchObject({
        barberoId: 3,
        porcentaje: 40,
        comision: 40000,
        pendiente: 20000,
        reservas: 2,
      });
      expect(resultado.pendientes).toEqual([
        expect.objectContaining({ reservaId: 42, monto: 20000 }),
      ]);
    });

    it('usa el porcentaje vigente en reservas históricas sin snapshot', async () => {
      repository.listarReservasCompletadas.mockResolvedValue([
        reserva({ porcentajeComisionReserva: null }),
      ]);

      const resultado = await service.obtenerComisiones({});

      expect(resultado.totalComisiones).toBe(25000);
      expect(resultado.pendientes[0].monto).toBe(25000);
    });
  });

  it('registra un pago y convierte el Decimal a número', async () => {
    repository.registrarPago.mockResolvedValue({
      reservaId: 42,
      barberoId: 3,
      monto: 20000,
      pagadoEn: new Date('2026-11-29T20:00:00.000Z'),
    });

    await expect(service.pagarComision(42)).resolves.toMatchObject({
      reservaId: 42,
      monto: 20000,
    });
    expect(repository.registrarPago).toHaveBeenCalledWith(42);
  });
});
