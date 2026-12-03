import {
  BYTES_TOKEN_CALIFICACION,
  CalificacionTokenService,
  HORAS_EXPIRACION_MAXIMAS,
  HORAS_EXPIRACION_POR_DEFECTO,
} from './calificacion-token.service';

describe('CalificacionTokenService', () => {
  const servicio = new CalificacionTokenService();
  const entornoOriginal = process.env;

  beforeEach(() => {
    process.env = { ...entornoOriginal };
    delete process.env.CALIFICACIONES_TOKEN_EXPIRACION_HORAS;
  });

  afterAll(() => {
    process.env = entornoOriginal;
  });

  describe('generarToken', () => {
    it('genera 64 caracteres hexadecimales (32 bytes)', () => {
      const token = servicio.generarToken();

      expect(token).toMatch(/^[a-f0-9]{64}$/);
      expect(token).toHaveLength(BYTES_TOKEN_CALIFICACION * 2);
    });

    it('no repite tokens entre llamadas', () => {
      const tokens = new Set(
        Array.from({ length: 50 }, () => servicio.generarToken()),
      );

      expect(tokens.size).toBe(50);
    });
  });

  describe('hashearToken', () => {
    it('produce SHA-256 hexadecimal determinista', () => {
      const token = 'a'.repeat(64);
      const hash = servicio.hashearToken(token);

      expect(hash).toMatch(/^[a-f0-9]{64}$/);
      expect(hash).toBe(servicio.hashearToken(token));
    });

    it('hashes distintos para tokens distintos', () => {
      expect(servicio.hashearToken('a'.repeat(64))).not.toBe(
        servicio.hashearToken('b'.repeat(64)),
      );
    });
  });

  describe('obtenerHorasExpiracion', () => {
    it('usa 720 horas por defecto', () => {
      expect(servicio.obtenerHorasExpiracion()).toBe(
        HORAS_EXPIRACION_POR_DEFECTO,
      );
    });

    it('respeta un valor configurado válido', () => {
      process.env.CALIFICACIONES_TOKEN_EXPIRACION_HORAS = '48';

      expect(servicio.obtenerHorasExpiracion()).toBe(48);
    });

    it('aplica el valor por defecto ante valores inválidos', () => {
      for (const valor of ['0', '-5', 'abc', '1.5']) {
        process.env.CALIFICACIONES_TOKEN_EXPIRACION_HORAS = valor;
        expect(servicio.obtenerHorasExpiracion()).toBe(
          HORAS_EXPIRACION_POR_DEFECTO,
        );
      }
    });

    it('limita el valor configurado al máximo permitido', () => {
      process.env.CALIFICACIONES_TOKEN_EXPIRACION_HORAS = '999999';

      expect(servicio.obtenerHorasExpiracion()).toBe(HORAS_EXPIRACION_MAXIMAS);
    });
  });

  describe('calcularExpiracion', () => {
    it('suma las horas configuradas al instante recibido', () => {
      process.env.CALIFICACIONES_TOKEN_EXPIRACION_HORAS = '12';
      const ahora = new Date('2026-12-03T10:00:00.000Z');

      expect(servicio.calcularExpiracion(ahora).toISOString()).toBe(
        '2026-12-03T22:00:00.000Z',
      );
    });
  });
});
