import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  EstadoRecompensa,
  EstadoTarjetaFidelizacion,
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
    acreditar: jest.fn(),
  };

  const configuracionService = {
    obtenerNumero: jest.fn(),
    obtenerTexto: jest.fn(),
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
      repository.acreditar.mockResolvedValue(true);

      const otorgada = await service.acreditarReservaCompletada(42, 7);

      expect(otorgada).toBe(true);
      expect(configuracionService.obtenerNumero).toHaveBeenCalledWith(
        CLAVES_CONFIGURACION.FIDELIZACION_INSIGNIAS_POR_TARJETA,
        VALORES_POR_DEFECTO_OPERATIVOS.FIDELIZACION_INSIGNIAS_POR_TARJETA,
        LIMITES_INSIGNIAS_TARJETA,
      );
      expect(configuracionService.obtenerTexto).toHaveBeenCalledWith(
        CLAVES_CONFIGURACION.FIDELIZACION_RECOMPENSA_DESCRIPCION,
        RECOMPENSA_FIDELIZACION_POR_DEFECTO,
      );
      expect(repository.acreditar).toHaveBeenCalledWith(
        7,
        42,
        5,
        'Corte gratis',
      );
    });
  });
});
