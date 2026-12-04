import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../auth/roles/roles.guard';
import { ROLES_KEY } from '../../../auth/roles/roles.decorator';
import { ClienteJwtAuthGuard } from '../../../auth/clientes/guards/cliente-jwt-auth.guard';
import { FidelizacionController } from './fidelizacion.controller';
import { FidelizacionService } from '../service/fidelizacion.service';

describe('FidelizacionController', () => {
  let controller: FidelizacionController;

  const service = {
    obtenerProgreso: jest.fn(),
    obtenerConfiguracion: jest.fn(),
    guardarConfiguracion: jest.fn(),
    buscarRecompensasPorTelefono: jest.fn(),
    canjearRecompensa: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FidelizacionController],
      providers: [{ provide: FidelizacionService, useValue: service }],
    })
      .overrideGuard(ClienteJwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<FidelizacionController>(FidelizacionController);
    jest.clearAllMocks();
  });

  it('delega obtenerTarjeta con el clienteId del token', async () => {
    service.obtenerProgreso.mockResolvedValue({ clienteId: 7 });

    const res = await controller.obtenerTarjeta(
      {
        cliente: {
          clienteId: 7,
          negocioId: 1,
          email: 'a@b.com',
          nombre: 'Ana',
        },
      },
      7,
    );

    expect(res).toEqual({ clienteId: 7 });
    expect(service.obtenerProgreso).toHaveBeenCalledWith(7, 7);
  });

  it('delega obtenerConfiguracion y guardarConfiguracion', async () => {
    service.obtenerConfiguracion.mockResolvedValue({ meta: 10, hitos: [] });
    service.guardarConfiguracion.mockResolvedValue({
      meta: 8,
      hitos: [{ posicion: 4, descripcion: 'Bebida' }],
    });

    await expect(controller.obtenerConfiguracion()).resolves.toEqual({
      meta: 10,
      hitos: [],
    });

    await expect(
      controller.guardarConfiguracion({
        meta: 8,
        hitos: [{ posicion: 4, descripcion: 'Bebida' }],
      }),
    ).resolves.toEqual({
      meta: 8,
      hitos: [{ posicion: 4, descripcion: 'Bebida' }],
    });
  });

  it('prioriza termino sobre telefono al buscar recompensas', async () => {
    service.buscarRecompensasPorTelefono.mockResolvedValue({
      cliente: { id: 1 },
    });

    await controller.buscarRecompensas('ana@correo.com', '3001234567');
    expect(service.buscarRecompensasPorTelefono).toHaveBeenCalledWith(
      'ana@correo.com',
    );

    await controller.buscarRecompensas(undefined, '3001234567');
    expect(service.buscarRecompensasPorTelefono).toHaveBeenCalledWith(
      '3001234567',
    );
  });

  it('delega canjearRecompensa', async () => {
    service.canjearRecompensa.mockResolvedValue({ id: 12, estado: 'CANJEADA' });

    await expect(controller.canjearRecompensa(12)).resolves.toEqual({
      id: 12,
      estado: 'CANJEADA',
    });
    expect(service.canjearRecompensa).toHaveBeenCalledWith(12);
  });

  it('restringe configuracion a SUPERADMIN/ADMINISTRADOR y canje a staff', () => {
    const reflector = new Reflector();
    expect(
      reflector.get<string[]>(
        ROLES_KEY,
        FidelizacionController.prototype.guardarConfiguracion,
      ),
    ).toEqual(['SUPERADMIN', 'ADMINISTRADOR']);
    expect(
      reflector.get<string[]>(
        ROLES_KEY,
        FidelizacionController.prototype.canjearRecompensa,
      ),
    ).toEqual(['SUPERADMIN', 'ADMINISTRADOR', 'BARBERO']);
  });
});
