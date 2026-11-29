# HE-11 — Tarjeta de fidelización (backend)

- **Herramienta**: OpenCode
- **Modelo**: deepseek-v4.1-flash-free
- **Sesión**: 2026-11-29T14:45:00-05:00
- **Commit resultante**: sin commit (pendiente de aprobación humana)
- **Rama**: `tarjetadefidelizacion`

---

## Prompt original del humano

> [Resumen literal de la instrucción] Implementar en el backend las HU HE-11-HU-01 a
> HE-11-HU-04 (tarjeta de fidelización: una tarjeta por cliente y barbería, una
> insignia por reserva completada, consulta de progreso "n de 10", cierre de ciclo
> a las 10 insignias con recompensa y reinicio). Solo backend; el frontend vendrá
> después. Entregar pruebas Postman o equivalentes. Recompensa: texto descriptivo
> configurable, sin mecánica de canje todavía. Aplicar la migración en la base de
> desarrollo.

---

## Plan ejecutado

1. **Esquema** (`prisma/schema.prisma`): enums `EstadoTarjetaFidelizacion` y
   `EstadoRecompensa`; modelos `TarjetaFidelizacion`, `Insignia`, `Recompensa`;
   `@@unique([negocioId, id])` en `Reservation` (destino de FK compuesta);
   back-relations en `Negocio` y `Cliente`.
2. **Migración** `prisma/migrations/20261129120000_agregar_fidelizacion`:
   3 tablas, índices únicos, FKs compuestas con `negocioId` e índice único
   `reservations_negocioId_id_key`. Aditiva, sin backfill. Aplicada con
   `npm run db:migrate:dev`.
3. **Aislamiento**: `TarjetaFidelizacion`, `Insignia` y `Recompensa` añadidos a
   `MODELOS_TENANT_SCOPED`.
4. **Configuración**: claves `fidelizacion_insignias_por_tarjeta` (def. 10, rango
   1–100) y `fidelizacion_recompensa_descripcion`, con semilla en
   `CLAVES_CONFIGURACION_OPERATIVA`.
5. **Módulo `src/modules/fidelizacion/`**: repositorio (transacción con
   `SELECT ... FOR UPDATE` sobre `Cliente`), servicio, controlador
   `GET /fidelizacion/tarjetas/:clienteId`, DTOs Swagger y
   `FidelizacionInfraModule` (sin ciclo de módulos).
6. **Ganchos**: `ClientesAuthService.loginConGoogle` asegura la tarjeta;
   `ReservasService.completarReserva` acredita en la transición y en la rama
   idempotente, saltando invitados sin `googleId`/`usuarioId`.
7. **Pruebas**: specs de servicio y repositorio de fidelización, casos nuevos en
   `reservas.service.spec.ts` y `clientes-auth.service.spec.ts`, expectativa de
   claves operativas actualizada.
8. **Documentación**: `docs/api/REFERENCIA_API.md` §13, `docs/DICCIONARIO_DE_DATOS.md`
   (ERD, enums, tablas 3.19–3.21), `DEBT-009` y colección Postman
   `docs/postman/fidelizacion.postman_collection.json`.

---

## Suposiciones asumidas

- La meta de insignias es configurable por barbería con valor por defecto 10.
- La recompensa es un texto descriptivo con estado `DISPONIBLE`/`CANJEADA`; el
  canje queda como deuda (`DEBT-009`), aprobado por el humano.
- Los invitados sin vínculo verificado no se acreditan hasta HE-11-HU-06.
- La tarjeta se crea de forma perezosa (login, consulta y primera acreditación)
  para que no haya que provisionar clientes existentes.

## Riesgos

- El contenedor MySQL local (`docker-compose.multitenant-dev.yml`) no estaba
  arrancado; se levantó para aplicar la migración. Si otro entorno no migra, las
  consultas de fidelización fallarán.
- La acreditación es best-effort respecto a la respuesta de `completarReserva`:
  si falla, la reserva queda `COMPLETED` y el reintento la repara (idempotente).

## Resultados

- `npx tsc --noEmit`: 0 errores.
- `npx eslint` (sin `--fix`): ver reporte de la sesión.
- `npx jest src/modules/fidelizacion`: 10/10.
- `npx jest src/modules/reservas/service/reservas.service.spec.ts`: 97/97.
- `npx jest src/auth/clientes/clientes-auth.service.spec.ts`: 12/12.
- `npm run db:migrate:dev`: todas las migraciones aplicadas.
