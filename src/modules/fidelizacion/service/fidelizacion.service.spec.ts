import * as crypto from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  EstadoRecompensa,
  EstadoTarjetaFidelizacion,
  ReservationStatus,
} from '../../../../generated/prisma/enums';
import {
  CLAVES_CONFIGURACION,
  LIMITES_INSIGNIAS_TARJETA,
  RECOMPENSA_FIDELIZACION_POR_DEFECTO,
  VALORES_POR_DEFECTO_OPERATIVOS,
} from '../../configuracion/configuracion.constants';
import { ConfiguracionService } from '../../configuracion/service/configuracion.service';
import { NegocioAislamientoService } from '../../negocios/negocio-aislamiento.service';
import { FidelizacionRepository } from '../repository/fidelizacion.repository';
import { FidelizacionService } from './fidelizacion.service';

describe('FidelizacionService', () => {
  let service: FidelizacionService;

  const repository = {
    asegurarTarjeta: jest.fn(),
    listarTarjetasCompletadas: jest.fn(),
    listarRecompensas: jest.fn(),
    buscarClientePorTermino: jest.fn(),
    canjearRecompensa: jest.fn(),
    acreditar: jest.fn(),
    obtenerReservaParaVincular: jest.fn(),
    vincularReservaACliente: jest.fn(),
  };

  const configuracionService = {
    obtenerNumero: jest.fn(),
    obtenerTexto: jest.fn(),
    obtenerJson: jest.fn(),
    guardarNumero: jest.fn(),
    guardarTexto: jest.fn(),
  };

  const aislamiento = {
    negocioIdRequerido: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FidelizacionService,
        { provide: FidelizacionRepository, useValue: repository },
        { provide: ConfiguracionService, useValue: configuracionService },
        { provide: NegocioAislamientoService, useValue: aislamiento },
      ],
    }).compile();

    service = module.get<FidelizacionService>(FidelizacionService);

    jest.clearAllMocks();
    aislamiento.negocioIdRequerido.mockReturnValue(1);
    configuracionService.obtenerNumero.mockImplementation(
      (_clave: string, porDefecto: number) => Promise.resolve(porDefecto),
    );
    configuracionService.obtenerTexto.mockImplementation(
      (_clave: string, porDefecto: string) => Promise.resolve(porDefecto),
    );
    configuracionService.obtenerJson.mockResolvedValue(null);
    repository.listarTarjetasCompletadas.mockResolvedValue([]);
    repository.listarRecompensas.mockResolvedValue([]);
  });

  describe('obtenerProgreso', () => {
    it('rechaza con 403 la tarjeta de otro cliente (HU-03)', async () => {
      await expect(service.obtenerProgreso(9, 7)).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      expect(repository.asegurarTarjeta).not.toHaveBeenCalled();
    });

    it('devuelve el progreso inicial 0 de 10 sin insignias', async () => {
      repository.asegurarTarjeta.mockResolvedValue({
        id: 5,
        ciclo: 1,
        insignias: 0,
        estado: EstadoTarjetaFidelizacion.ACTIVA,
        completadaEn: null,
      });

      const progreso = await service.obtenerProgreso(7, 7);

      expect(progreso.meta).toBe(10);
      expect(progreso.hitos).toEqual([
        { posicion: 10, descripcion: RECOMPENSA_FIDELIZACION_POR_DEFECTO },
      ]);
      expect(progreso.tarjetaActual).toEqual({
        id: 5,
        ciclo: 1,
        insignias: 0,
        faltan: 10,
      });
      expect(progreso.tarjetasCompletadas).toEqual([]);
      expect(progreso.recompensas).toEqual([]);
      expect(repository.asegurarTarjeta).toHaveBeenCalledWith(7);
    });

    it('devuelve los ciclos completados y el estado de las recompensas', async () => {
      repository.asegurarTarjeta.mockResolvedValue({
        id: 6,
        ciclo: 2,
        insignias: 3,
        estado: EstadoTarjetaFidelizacion.ACTIVA,
        completadaEn: null,
      });
      repository.listarTarjetasCompletadas.mockResolvedValue([
        {
          id: 5,
          ciclo: 1,
          insignias: 10,
          estado: EstadoTarjetaFidelizacion.COMPLETADA,
          completadaEn: new Date('2026-11-20T20:00:00.000Z'),
        },
      ]);
      repository.listarRecompensas.mockResolvedValue([
        {
          id: 1,
          ciclo: 1,
          posicion: 10,
          descripcion: 'Corte gratis',
          estado: EstadoRecompensa.DISPONIBLE,
          emitidaEn: new Date('2026-11-20T20:00:00.000Z'),
          canjeadaEn: null,
        },
      ]);

      const progreso = await service.obtenerProgreso(7, 7);

      expect(progreso.tarjetaActual.faltan).toBe(7);
      expect(progreso.tarjetasCompletadas).toHaveLength(1);
      expect(progreso.recompensas[0]).toMatchObject({
        ciclo: 1,
        descripcion: 'Corte gratis',
        estado: EstadoRecompensa.DISPONIBLE,
      });
    });
  });

  describe('acreditarReservaCompletada', () => {
    it('usa la meta y la descripción configuradas por la barbería', async () => {
      configuracionService.obtenerNumero.mockResolvedValue(5);
      configuracionService.obtenerTexto.mockResolvedValue('Corte gratis');
      repository.acreditar.mockResolvedValue({
        acreditada: true,
        recompensasDesbloqueadas: [],
      });

      const resultado = await service.acreditarReservaCompletada(42, 7);

      expect(resultado).toEqual({
        acreditada: true,
        recompensasDesbloqueadas: [],
      });
      expect(configuracionService.obtenerNumero).toHaveBeenCalledWith(
        CLAVES_CONFIGURACION.FIDELIZACION_INSIGNIAS_POR_TARJETA,
        VALORES_POR_DEFECTO_OPERATIVOS.FIDELIZACION_INSIGNIAS_POR_TARJETA,
        LIMITES_INSIGNIAS_TARJETA,
      );
      expect(configuracionService.obtenerTexto).toHaveBeenCalledWith(
        CLAVES_CONFIGURACION.FIDELIZACION_RECOMPENSA_DESCRIPCION,
        RECOMPENSA_FIDELIZACION_POR_DEFECTO,
      );
      expect(repository.acreditar).toHaveBeenCalledWith(7, 42, 5, [
        { posicion: 5, descripcion: 'Corte gratis' },
      ]);
    });
  });

  describe('guardarConfiguracion', () => {
    it('guarda la meta y los hitos ordenados por posición', async () => {
      const resp = await service.guardarConfiguracion({
        meta: 10,
        hitos: [
          { posicion: 10, descripcion: 'Corte gratis' },
          { posicion: 3, descripcion: 'Bebida gratis' },
        ],
      });

      expect(resp.hitos).toEqual([
        { posicion: 3, descripcion: 'Bebida gratis' },
        { posicion: 10, descripcion: 'Corte gratis' },
      ]);
      expect(configuracionService.guardarNumero).toHaveBeenCalledWith(
        1,
        CLAVES_CONFIGURACION.FIDELIZACION_INSIGNIAS_POR_TARJETA,
        10,
      );
      expect(configuracionService.guardarTexto).toHaveBeenCalledWith(
        1,
        CLAVES_CONFIGURACION.FIDELIZACION_HITOS,
        JSON.stringify([
          { posicion: 3, descripcion: 'Bebida gratis' },
          { posicion: 10, descripcion: 'Corte gratis' },
        ]),
      );
    });

    it('rechaza posiciones fuera de rango o repetidas', async () => {
      await expect(
        service.guardarConfiguracion({
          meta: 5,
          hitos: [{ posicion: 6, descripcion: 'Corte' }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      await expect(
        service.guardarConfiguracion({
          meta: 10,
          hitos: [
            { posicion: 3, descripcion: 'A' },
            { posicion: 3, descripcion: 'B' },
          ],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('obtenerConfiguracion', () => {
    it('lee los hitos guardados en JSON cuando existen', async () => {
      configuracionService.obtenerNumero.mockResolvedValue(10);
      configuracionService.obtenerTexto.mockResolvedValue(
        JSON.stringify([
          { posicion: 3, descripcion: 'Bebida gratis' },
          { posicion: 10, descripcion: 'Corte gratis' },
        ]),
      );

      const cfg = await service.obtenerConfiguracion();

      expect(cfg).toEqual({
        meta: 10,
        hitos: [
          { posicion: 3, descripcion: 'Bebida gratis' },
          { posicion: 10, descripcion: 'Corte gratis' },
        ],
      });
    });
  });

  describe('buscarRecompensasPorTelefono', () => {
    it('rechaza correo inválido o teléfono muy corto', async () => {
      await expect(
        service.buscarRecompensasPorTelefono('mal@'),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.buscarRecompensasPorTelefono('123'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lanza NotFoundException si no existe el cliente', async () => {
      repository.buscarClientePorTermino.mockResolvedValue(null);

      await expect(
        service.buscarRecompensasPorTelefono('cliente@correo.com'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('devuelve cliente, progreso de tarjeta y recompensas al buscar por correo', async () => {
      repository.buscarClientePorTermino.mockResolvedValue({
        id: 7,
        nombre: 'Felipe',
        apellido: 'Armero',
        telefono: '3001234567',
        email: 'felipe@correo.com',
      });
      repository.asegurarTarjeta.mockResolvedValue({
        id: 5,
        ciclo: 1,
        insignias: 3,
        estado: EstadoTarjetaFidelizacion.ACTIVA,
        completadaEn: null,
      });

      const res =
        await service.buscarRecompensasPorTelefono('felipe@correo.com');

      expect(res.cliente.email).toBe('felipe@correo.com');
      expect(res.tarjetaActual).toEqual({
        id: 5,
        ciclo: 1,
        insignias: 3,
        faltan: 7,
      });
    });
  });

  describe('canjearRecompensa', () => {
    it('delega al repositorio y devuelve la recompensa canjeada', async () => {
      const ahora = new Date('2026-12-03T16:00:00.000Z');
      repository.canjearRecompensa.mockResolvedValue({
        id: 12,
        ciclo: 1,
        posicion: 3,
        descripcion: 'Bebida',
        estado: EstadoRecompensa.CANJEADA,
        emitidaEn: ahora,
        canjeadaEn: ahora,
      });

      const res = await service.canjearRecompensa(12);

      expect(res.estado).toBe(EstadoRecompensa.CANJEADA);
      expect(repository.canjearRecompensa).toHaveBeenCalledWith(12);
    });
  });

  describe('vincularReservaInvitado', () => {
    const tokenPlano = 'tok-invitado-123';
    const tokenHash = crypto
      .createHash('sha256')
      .update(tokenPlano)
      .digest('hex');

    it('lanza NotFoundException si la reserva no existe o el token no coincide', async () => {
      repository.obtenerReservaParaVincular.mockResolvedValue(null);

      await expect(
        service.vincularReservaInvitado(7, 99, tokenPlano),
      ).rejects.toBeInstanceOf(NotFoundException);

      repository.obtenerReservaParaVincular.mockResolvedValue({
        id: 99,
        clienteId: 5,
        status: ReservationStatus.COMPLETED,
        gestionTokenHash: tokenHash,
      });

      await expect(
        service.vincularReservaInvitado(7, 99, 'otro-token'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('vincula al cliente autenticado y acredita si la reserva está COMPLETED', async () => {
      repository.obtenerReservaParaVincular.mockResolvedValue({
        id: 99,
        clienteId: 5,
        status: ReservationStatus.COMPLETED,
        gestionTokenHash: tokenHash,
      });
      repository.vincularReservaACliente.mockResolvedValue(undefined);
      repository.acreditar.mockResolvedValue({
        acreditada: true,
        recompensasDesbloqueadas: [],
      });

      const progreso = await service.vincularReservaInvitado(
        7,
        99,
        ` ${tokenPlano} `,
      );

      expect(repository.vincularReservaACliente).toHaveBeenCalledWith(99, 7);
      expect(repository.acreditar).toHaveBeenCalled();
      expect(progreso.tarjetaActual.insignias).toBe(3);
    });

    it('no re-vincula ni acredita si ya pertenece al cliente y no está COMPLETED', async () => {
      repository.obtenerReservaParaVincular.mockResolvedValue({
        id: 99,
        clienteId: 7,
        status: ReservationStatus.CONFIRMED,
        gestionTokenHash: tokenHash,
      });

      await service.vincularReservaInvitado(7, 99, tokenPlano);

      expect(repository.vincularReservaACliente).not.toHaveBeenCalled();
      expect(repository.acreditar).not.toHaveBeenCalled();
    });
  });

  describe('guardarConfiguracion validaciones extra', () => {
    it('rechaza hitos con descripción vacía', async () => {
      await expect(
        service.guardarConfiguracion({
          meta: 5,
          hitos: [{ posicion: 3, descripcion: '   ' }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('usa la descripción por defecto si el JSON de hitos está corrupto', async () => {
      configuracionService.obtenerNumero.mockResolvedValue(10);
      configuracionService.obtenerTexto
        .mockResolvedValueOnce('{json-invalido')
        .mockResolvedValueOnce('Corte gratis');

      const cfg = await service.obtenerConfiguracion();

      expect(cfg).toEqual({
        meta: 10,
        hitos: [{ posicion: 10, descripcion: 'Corte gratis' }],
      });
    });
  });
});
