import { Logger } from '@nestjs/common';
import { ReservationStatus } from '../../../../generated/prisma/enums';
import type { MailerService } from '@nestjs-modules/mailer';
import {
  CalificacionesRepository,
  type ReservaCalificable,
} from '../repository/calificaciones.repository';
import {
  InvitacionCalificacionService,
  URL_CALIFICACION_POR_DEFECTO,
  escaparHtml,
} from './invitacion-calificacion.service';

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

const tokenGuardado = {
  id: 9,
  reservaId: 42,
  tokenHash: 'hash',
  expiraEn: new Date('2027-01-01T00:00:00.000Z'),
  usadoEn: null as Date | null,
  enviadaEn: null as Date | null,
};

describe('InvitacionCalificacionService', () => {
  const repository = {
    obtenerReservaParaCalificar: jest.fn(),
    obtenerTokenPorReserva: jest.fn(),
    crearToken: jest.fn(),
    rotarToken: jest.fn(),
    marcarInvitacionEnviada: jest.fn(),
  };
  const tokenService = {
    generarToken: jest.fn(() => 'token-en-claro'),
    hashearToken: jest.fn(() => 'hash'),
    calcularExpiracion: jest.fn(() => new Date('2027-01-01T00:00:00.000Z')),
    obtenerHorasExpiracion: jest.fn(() => 720),
  };
  const sendMail = jest.fn();
  const mailer = { sendMail } as unknown as MailerService;

  const crearServicio = (
    conMailer: boolean = true,
  ): InvitacionCalificacionService =>
    new InvitacionCalificacionService(
      repository as unknown as CalificacionesRepository,
      tokenService,
      conMailer ? mailer : undefined,
    );

  let service: InvitacionCalificacionService;
  const entornoOriginal = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...entornoOriginal };
    delete process.env.CALIFICACIONES_URL_BASE;
    delete process.env.FRONTEND_URL;

    service = crearServicio();
    repository.obtenerReservaParaCalificar.mockResolvedValue(reservaBase);
    repository.obtenerTokenPorReserva.mockResolvedValue(null);
    repository.crearToken.mockResolvedValue(tokenGuardado);
    repository.rotarToken.mockResolvedValue(tokenGuardado);
    repository.marcarInvitacionEnviada.mockResolvedValue(undefined);
    sendMail.mockResolvedValue(undefined);
  });

  afterAll(() => {
    process.env = entornoOriginal;
  });

  it('no hace nada si MailerService no está disponible', async () => {
    service = crearServicio(false);

    await service.invitarSiCorresponde(42);

    expect(repository.obtenerReservaParaCalificar).not.toHaveBeenCalled();
  });

  it('no envía si la reserva no existe', async () => {
    repository.obtenerReservaParaCalificar.mockResolvedValue(null);

    await service.invitarSiCorresponde(42);

    expect(sendMail).not.toHaveBeenCalled();
  });

  it('no envía si la reserva no está COMPLETED', async () => {
    repository.obtenerReservaParaCalificar.mockResolvedValue({
      ...reservaBase,
      status: ReservationStatus.CONFIRMED,
    });

    await service.invitarSiCorresponde(42);

    expect(sendMail).not.toHaveBeenCalled();
  });

  it('no envía si el cliente no tiene correo', async () => {
    repository.obtenerReservaParaCalificar.mockResolvedValue({
      ...reservaBase,
      cliente: { ...reservaBase.cliente, email: null },
    });

    await service.invitarSiCorresponde(42);

    expect(sendMail).not.toHaveBeenCalled();
  });

  it('no reenvía si la invitación ya se había enviado', async () => {
    repository.obtenerTokenPorReserva.mockResolvedValue({
      ...tokenGuardado,
      enviadaEn: new Date('2026-11-21T10:00:00.000Z'),
    });

    await service.invitarSiCorresponde(42);

    expect(repository.crearToken).not.toHaveBeenCalled();
    expect(repository.rotarToken).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('crea el token, envía el correo y marca la invitación', async () => {
    await service.invitarSiCorresponde(42);

    expect(repository.crearToken).toHaveBeenCalledWith({
      reservaId: 42,
      tokenHash: 'hash',
      expiraEn: tokenGuardado.expiraEn,
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'ana@example.com',
        subject: expect.stringContaining('Barbería Elite VIP'),
      }),
    );
    const enviado = sendMail.mock.calls[0][0];
    expect(enviado.text).toContain('token-en-claro');
    expect(enviado.text).toContain('negocio=elite');
    expect(repository.marcarInvitacionEnviada).toHaveBeenCalledWith(
      9,
      expect.any(Date),
    );
  });

  it('rota el token si la invitación existía pero no se había enviado', async () => {
    repository.obtenerTokenPorReserva.mockResolvedValue(tokenGuardado);

    await service.invitarSiCorresponde(42);

    expect(repository.rotarToken).toHaveBeenCalledWith(
      9,
      'hash',
      tokenGuardado.expiraEn,
    );
    expect(repository.crearToken).not.toHaveBeenCalled();
    expect(repository.marcarInvitacionEnviada).toHaveBeenCalled();
  });

  it('absorbe un fallo de SMTP y no marca la invitación como enviada', async () => {
    sendMail.mockRejectedValue(new Error('SMTP caído'));

    await expect(service.invitarSiCorresponde(42)).resolves.toBeUndefined();

    expect(repository.marcarInvitacionEnviada).not.toHaveBeenCalled();
  });

  it('usa CALIFICACIONES_URL_BASE cuando está configurada', () => {
    process.env.CALIFICACIONES_URL_BASE = 'https://app.example.com/valorar/';

    expect(service.construirEnlace('abc', 'elite')).toBe(
      'https://app.example.com/valorar?token=abc&negocio=elite',
    );
  });

  it('usa FRONTEND_URL/calificar como valor por defecto', () => {
    process.env.FRONTEND_URL = 'https://barberia.example.com';

    expect(service.construirEnlace('abc', 'elite')).toBe(
      'https://barberia.example.com/calificar?token=abc&negocio=elite',
    );
  });

  it('usa la URL local por defecto sin configuración', () => {
    expect(service.construirEnlace('abc', 'elite')).toBe(
      `${URL_CALIFICACION_POR_DEFECTO}?token=abc&negocio=elite`,
    );
  });

  it('escapa el HTML del correo', () => {
    expect(escaparHtml('<script>"x"</script>')).toBe(
      '&lt;script&gt;&quot;x&quot;&lt;/script&gt;',
    );
  });

  it('registra un error sin propagarlo cuando falla el repositorio', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    repository.obtenerReservaParaCalificar.mockRejectedValue(
      new Error('BD caída'),
    );

    await expect(service.invitarSiCorresponde(42)).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalled();

    errorSpy.mockRestore();
  });

  it('invitarParaCompletado genera enlace para WhatsApp aunque el cliente no tenga correo', async () => {
    repository.obtenerReservaParaCalificar.mockResolvedValue({
      ...reservaBase,
      cliente: {
        nombre: 'Ana',
        apellido: 'Gómez',
        email: null,
        telefono: '3001234567',
      },
    });

    const enlace = await service.invitarParaCompletado(42);

    expect(enlace).toContain('calificar?token=');
    expect(enlace).toContain('negocio=elite');
    expect(sendMail).not.toHaveBeenCalled();
    expect(repository.marcarInvitacionEnviada).toHaveBeenCalledTimes(1);
  });

  it('invitarParaCompletado devuelve el enlace para WhatsApp aunque sendMail falle por SMTP', async () => {
    repository.obtenerReservaParaCalificar.mockResolvedValue({
      ...reservaBase,
      cliente: {
        nombre: 'Ana',
        apellido: 'Gómez',
        email: 'ana@example.com',
        telefono: '3001234567',
      },
    });
    sendMail.mockRejectedValueOnce(new Error('SMTP timeout'));

    const enlace = await service.invitarParaCompletado(42);

    expect(enlace).toContain('calificar?token=');
    expect(enlace).toContain('negocio=elite');
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(repository.marcarInvitacionEnviada).toHaveBeenCalledTimes(1);
  });
});
