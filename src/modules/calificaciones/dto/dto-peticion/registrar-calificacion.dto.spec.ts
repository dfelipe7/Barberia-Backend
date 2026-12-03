import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegistrarCalificacionDto } from './registrar-calificacion.dto';

/**
 * Valida un DTO con las MISMAS reglas que aplica el `ValidationPipe` global
 * (`whitelist` y `forbidNonWhitelisted`).
 */
async function validar(datos: Record<string, unknown>): Promise<string[]> {
  const instancia = plainToInstance(RegistrarCalificacionDto, datos);

  const errores = await validate(instancia, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  return errores.flatMap((error) => Object.values(error.constraints ?? {}));
}

describe('RegistrarCalificacionDto', () => {
  it('acepta 5 estrellas con comentario', async () => {
    const errores = await validar({
      estrellas: 5,
      comentario: 'Excelente atención.',
    });

    expect(errores).toEqual([]);
  });

  it('acepta 1 estrella sin comentario', async () => {
    expect(await validar({ estrellas: 1 })).toEqual([]);
  });

  it('recorta el comentario y trata el texto vacío como ausente', async () => {
    const instancia = plainToInstance(RegistrarCalificacionDto, {
      estrellas: 4,
      comentario: '   ',
    });

    expect(instancia.comentario).toBeUndefined();
    expect(await validate(instancia, { whitelist: true })).toEqual([]);
  });

  it('rechaza 0 estrellas', async () => {
    expect((await validar({ estrellas: 0 })).length).toBeGreaterThan(0);
  });

  it('rechaza 6 estrellas', async () => {
    expect((await validar({ estrellas: 6 })).length).toBeGreaterThan(0);
  });

  it('rechaza estrellas decimales', async () => {
    expect((await validar({ estrellas: 4.5 })).length).toBeGreaterThan(0);
  });

  it('rechaza estrellas como texto no numérico', async () => {
    expect((await validar({ estrellas: 'cinco' })).length).toBeGreaterThan(0);
  });

  it('acepta estrellas numéricas enviadas como texto', async () => {
    expect(await validar({ estrellas: '5' })).toEqual([]);
  });

  it('rechaza la ausencia de estrellas', async () => {
    expect((await validar({ comentario: 'Sin nota' })).length).toBeGreaterThan(
      0,
    );
  });

  it('acepta un comentario de 500 caracteres', async () => {
    expect(
      await validar({ estrellas: 5, comentario: 'a'.repeat(500) }),
    ).toEqual([]);
  });

  it('rechaza un comentario de 501 caracteres', async () => {
    expect(
      (await validar({ estrellas: 5, comentario: 'a'.repeat(501) })).length,
    ).toBeGreaterThan(0);
  });

  it('rechaza campos desconocidos (intento de manipular IDs)', async () => {
    const errores = await validar({
      estrellas: 5,
      reservaId: 42,
      clienteId: 7,
      negocioId: 1,
    });

    expect(errores.length).toBeGreaterThan(0);
  });
});
