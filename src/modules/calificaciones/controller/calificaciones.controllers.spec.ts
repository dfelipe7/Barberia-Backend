import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../auth/roles/roles.guard';
import { ROLES_KEY } from '../../../auth/roles/roles.decorator';
import { CalificacionesAdminController } from './calificaciones-admin.controller';
import { InvitacionCalificacionController } from './invitacion-calificacion.controller';
import {
  CalificacionesService,
  MENSAJE_INVITACION_INVALIDA,
} from '../service/calificaciones.service';

const TOKEN_VALIDO = 'a'.repeat(64);
const TOKEN_ALTERNO = 'b'.repeat(64);

describe('Calificaciones controllers (RBAC y delegación)', () => {
  let adminController: CalificacionesAdminController;
  let invitacionController: InvitacionCalificacionController;

  const calificacionesService = {
    validarInvitacion: jest.fn(),
    registrarCalificacion: jest.fn(),
    listar: jest.fn(),
    obtenerPorId: jest.fn(),
    obtenerEstadisticasGenerales: jest.fn(),
    obtenerEstadisticasBarberos: jest.fn(),
    obtenerEstadisticasServicios: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [
        InvitacionCalificacionController,
        CalificacionesAdminController,
      ],
      providers: [
        { provide: CalificacionesService, useValue: calificacionesService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    adminController = module.get(CalificacionesAdminController);
    invitacionController = module.get(InvitacionCalificacionController);
    jest.clearAllMocks();
  });

  describe('autorización de CalificacionesAdminController', () => {
    it('exige JwtAuthGuard, RolesGuard y roles SUPERADMIN / ADMINISTRADOR', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        CalificacionesAdminController,
      ) as unknown[];
      const roles = Reflect.getMetadata(
        ROLES_KEY,
        CalificacionesAdminController,
      ) as string[];

      expect(guards).toEqual([JwtAuthGuard, RolesGuard]);
      expect(roles).toEqual(['SUPERADMIN', 'ADMINISTRADOR']);
    });

    it('delega estadísticas y consultas administrativas al servicio', async () => {
      const filtroEstadisticas = { desde: '2026-11-01', hasta: '2026-11-30' };
      const filtroListado = { pagina: 1, porPagina: 20 } as never;

      await adminController.estadisticasGenerales(filtroEstadisticas);
      await adminController.estadisticasBarberos(filtroEstadisticas);
      await adminController.estadisticasServicios(filtroEstadisticas);
      await adminController.listar(filtroListado);
      await adminController.obtenerPorId(7);

      expect(
        calificacionesService.obtenerEstadisticasGenerales,
      ).toHaveBeenCalledWith(filtroEstadisticas);
      expect(
        calificacionesService.obtenerEstadisticasBarberos,
      ).toHaveBeenCalledWith(filtroEstadisticas);
      expect(
        calificacionesService.obtenerEstadisticasServicios,
      ).toHaveBeenCalledWith(filtroEstadisticas);
      expect(calificacionesService.listar).toHaveBeenCalledWith(filtroListado);
      expect(calificacionesService.obtenerPorId).toHaveBeenCalledWith(7);
    });
  });

  describe('InvitacionCalificacionController (público por token)', () => {
    it('no tiene guardias ni roles de sesión en el controlador público', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        InvitacionCalificacionController,
      ) as unknown[] | undefined;
      const roles = Reflect.getMetadata(
        ROLES_KEY,
        InvitacionCalificacionController,
      ) as string[] | undefined;

      expect(guards).toBeUndefined();
      expect(roles).toBeUndefined();
    });

    it('prioriza X-Rating-Token sobre el query token', async () => {
      await invitacionController.validar(TOKEN_VALIDO, {
        token: TOKEN_ALTERNO,
      });

      expect(calificacionesService.validarInvitacion).toHaveBeenCalledWith(
        TOKEN_VALIDO,
      );
    });

    it('acepta el token por query al registrar', async () => {
      const dto = { estrellas: 5, comentario: 'Excelente' };
      await invitacionController.registrar(
        undefined,
        { token: TOKEN_VALIDO },
        dto,
      );

      expect(calificacionesService.registrarCalificacion).toHaveBeenCalledWith(
        TOKEN_VALIDO,
        dto,
      );
    });

    it('rechaza con 400 si falta el token o tiene formato inválido', async () => {
      await expect(invitacionController.validar(undefined, {})).rejects.toThrow(
        new BadRequestException(MENSAJE_INVITACION_INVALIDA),
      );
      await expect(
        invitacionController.registrar('token-invalido', {}, { estrellas: 5 }),
      ).rejects.toThrow(new BadRequestException(MENSAJE_INVITACION_INVALIDA));
      expect(calificacionesService.validarInvitacion).not.toHaveBeenCalled();
      expect(
        calificacionesService.registrarCalificacion,
      ).not.toHaveBeenCalled();
    });
  });
});
