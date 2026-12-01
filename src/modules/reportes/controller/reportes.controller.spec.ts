import {
  FiltroReportesDto,
  FiltroServiciosDto,
} from '../dto/dto-peticion/filtro-reportes.dto';
import { PagarComisionDto } from '../dto/dto-peticion/pagar-comision.dto';
import { ReportesService } from '../service/reportes.service';
import { ReportesController } from './reportes.controller';

describe('ReportesController (HE-09)', () => {
  const service = {
    obtenerIngresos: jest.fn(),
    obtenerServicios: jest.fn(),
    obtenerComisiones: jest.fn(),
    pagarComision: jest.fn(),
  };
  const controller = new ReportesController(
    service as unknown as ReportesService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('obtenerIngresos delega el filtro al servicio', async () => {
    const filtro = {
      desde: '2026-11-01',
      hasta: '2026-11-30',
    } as FiltroReportesDto;
    const respuesta = {
      moneda: 'COP',
      desde: filtro.desde,
      hasta: filtro.hasta,
      totalIngresos: 500000,
      totalReservas: 10,
      porBarbero: [],
    };
    service.obtenerIngresos.mockResolvedValue(respuesta);

    await expect(controller.obtenerIngresos(filtro)).resolves.toBe(respuesta);
    expect(service.obtenerIngresos).toHaveBeenCalledWith(filtro);
  });

  it('obtenerServicios delega el filtro y la identidad resuelta del token', async () => {
    const filtro: FiltroServiciosDto = { limite: 50 };
    const usuario = { id: 7, roles: ['BARBERO'] };
    const respuesta = { moneda: 'COP', limite: 50, total: 0, servicios: [] };
    service.obtenerServicios.mockResolvedValue(respuesta);

    await expect(
      controller.obtenerServicios(filtro, { user: usuario }),
    ).resolves.toBe(respuesta);
    expect(service.obtenerServicios).toHaveBeenCalledWith(
      filtro,
      usuario,
      usuario.roles,
    );
  });

  it('obtenerComisiones delega el filtro al servicio', async () => {
    const filtro = { barberoId: 3 } as FiltroReportesDto;
    const respuesta = {
      moneda: 'COP',
      desde: null,
      hasta: null,
      totalIngresos: 500000,
      totalComisiones: 200000,
      cajaNeta: 300000,
      totalPagado: 120000,
      totalPendiente: 80000,
      porBarbero: [],
      pendientes: [],
    };
    service.obtenerComisiones.mockResolvedValue(respuesta);

    await expect(controller.obtenerComisiones(filtro)).resolves.toBe(respuesta);
    expect(service.obtenerComisiones).toHaveBeenCalledWith(filtro);
  });

  it('pagarComision delega el identificador de la reserva al servicio', async () => {
    const dto: PagarComisionDto = { reservaId: 42 };
    const respuesta = {
      reservaId: 42,
      barberoId: 3,
      monto: 20000,
      pagadoEn: new Date('2026-11-29T20:00:00.000Z'),
    };
    service.pagarComision.mockResolvedValue(respuesta);

    await expect(controller.pagarComision(dto)).resolves.toBe(respuesta);
    expect(service.pagarComision).toHaveBeenCalledWith(42);
  });
});
