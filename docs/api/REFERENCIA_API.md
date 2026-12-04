<!--
Trazabilidad:
- REQ: REQ-008, REQ-009, REQ-010
- Modelo ejecutor: minimax-m3.1-flash-free
- Propósito: referencia formal de la API real del backend (rutas, autenticación, reglas y respuestas).
- Responsabilidad: documento; describe el comportamiento observado en el código y no lo modifica.
-->

# Referencia formal de la API

> **Fuente de verdad**: el código fuente de este repositorio. Este documento **describe** lo
> que el backend hace hoy; no sustituye a Swagger. Toda ruta, rol, DTO y código de error
> citados aquí se han leído en el fichero correspondiente (ver §9).

- Base: `http(s)://<host>:<puerto>` — **no hay prefijo global de ruta** (`main.ts` no llama a
  `setGlobalPrefix`), por lo que las rutas cuelgan de la raíz.
- Puerto por defecto: `process.env.PORT ?? 3000`.
- Swagger UI: `GET /api/docs` (habilitado según `src/common/config/swagger.config.ts`).
- OpenAPI: `GET /api/docs-json`.

---

## 1. Convenciones globales

### 1.1 Autenticación

Dos tipos de sesión, con **secreto y audiencia propios** e incompatibles entre sí
(`src/auth/clientes/cliente-jwt.constants.ts` → `AUDIENCIA_CLIENTE = 'barberia-clientes'`):

| Tipo | Emisor | Audiencia | Guards que lo aceptan |
|------|--------|-----------|----------------------|
| Personal (barbero, administrador,|superadmin de negocio) | `POST /auth/google` | `barberia` | `JwtAuthGuard` |
| Cliente | `POST /auth/clientes/google` | `barberia-clientes` | `ClienteJwtAuthGuard` |

- Cabecera: `Authorization: Bearer <accessToken>`.
- Un token de personal es **rechazado** por las rutas de cliente y viceversa.
- `POST /auth/refresh` (guard `JwtSesionGuard`) renueva el token de personal recalculando
  los roles vigentes en base de datos, de modo que revocar un perfil surte efecto inmediato.

### 1.2 Contexto de negocio (multitenant)

El negocio (tenant) se resuelve **por petición**, con esta prioridad
(`src/modules/negocios/service/negocio-resolucion.service.ts`):

1. **Subdominio** — `acme.<NEGOCIO_DOMINIO_BASE>` → `slug = acme`. Es el mecanismo de
   producción. Sin `NEGOCIO_DOMINIO_BASE` configurado, el `Host` **no** se interpreta.
2. **Cabecera `X-Negocio-Slug`** — alternativa para clientes móviles, emuladores y entornos
   sin subdominio. Restrictible en producción con `NEGOCIO_PERMITIR_HEADER_SLUG=false`.

Reglas:

- Si la petición **no apunta** a ningún negocio → la cadena continúa **sin contexto**
  (comportamiento de plataforma).
- Si apunta a un negocio **inexistente o inactivo** → **404**, sin revelar si existe pero
  está inactivo (misma respuesta en ambos casos).
- El contexto se propaga con `AsyncLocalStorage`
  (`src/modules/negocios/negocio-contexto.service.ts`) a lo largo de toda la cadena
  asíncrona, y la extensión `prisma-extension-aislamiento.ts` añade automáticamente el
  filtro `negocioId` a los modelos con ámbito de negocio
  (`src/modules/negocios/aislamiento.constants.ts`).
- `POST /auth/tenant/:slug` cambia de negocio la sesión de personal en caliente.

### 1.3 Validación de entrada

`ValidationPipe` global (`src/main.ts`):

```ts
new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })
```

Consecuencia práctica: **un campo no declarado en el DTO provoca 400**, y los parámetros
de ruta y query también se validan cuando tienen DTO.

### 1.4 Formato de error

Filtro global `src/logger/all-exceptions.filter.ts` (`@Catch()`), para **todas** las
excepciones:

```json
{
  "statusCode": 409,
  "timestamp": "2026-10-21T00:00:00.000Z",
  "path": "/reservas",
  "message": "La franja solicitada ya está ocupada",
  "code": "SLOT_TAKEN"
}
```

- `message`: string o array de strings (errores de validación de `class-validator`).
- `code`: **solo** en los conflictos de dominio; es el valor de
  `src/common/exceptions/domain-conflict.exception.ts`.
- `path`: la ruta **saneada** (REQ-010): los valores sensibles de la query string
  aparecen como `[redactado]`. Antes se devolvía la URL cruda.
- Los errores 5xx y de base de datos se registran como error crítico y generan alerta por
  correo; los 400 y 409 se registran como error de cliente.
- Cabecera de respuesta `X-Request-Id`: UUID que identifica la petición y permite
  correlacionar la respuesta con el log y con el correo de alerta.

**Qué se registra y qué se notifica (REQ-009)**: el contexto que va al logger y al correo
de alerta se construye con una **lista blanca** (`timestamp`, `method`, `path` saneada,
`status`, `requestId`, `codigoError`, `ip`, `user`, `message`). **El cuerpo de la
petición no se registra ni se envía por correo**: es donde viajan el ID token de Google,
las contraseñas y los datos de acceso. La ruta se sanea: se redactan los segmentos con
forma de credencial y los valores sensibles de la query string.

**Qué se devuelve al cliente (REQ-010)**: la respuesta de error usa **la misma ruta
saneada** que el log y el correo. Un secreto en la query string no sale en el cuerpo de
la respuesta, ni en los logs, ni en el correo de alerta. El resto del contrato de la
respuesta (`statusCode`, `timestamp`, `message`, `code`, `details`) no cambia, y la
cabecera `X-Request-Id` se conserva.

### 1.5 Códigos de dominio (`code`, HTTP 409)

| Código | Significado |
|--------|-------------|
| `SERVICE_INACTIVE` | El servicio no está activo en este negocio. |
| `BARBER_INACTIVE` | El barbero no está activo. |
| `BARBER_NO_SCHEDULE` | El barbero no tiene horario para esa fecha/hora. |
| `NO_BARBER_FOR_SERVICE` | Ningún barbero del negocio presta el servicio. |
| `SLOT_TAKEN` | La franja ya está reservada. |
| `DUPLICATE_OWN_RESERVATION` | El cliente ya tiene una reserva propia en esa franja. |
| `IDEMPOTENCY_KEY_CONFLICT` | La `Idempotency-Key` ya se usó con un cuerpo distinto. |

### 1.6 Idempotencia

`POST /reservas` acepta la cabecera opcional `Idempotency-Key` (UUID v4, validado con
`src/modules/reservas/common/regex-uuid-v4.ts`).

- Misma clave + mismo negocio → devuelve la **misma** reserva (mismo `id`) y **no** escribe.
- Misma clave + negocio distinto → reserva distinta (el índice es `(negocioId, idempotencyKey)`).
- La unicidad la impone un índice UNIQUE en base de datos, no solo la lógica de aplicación.

### 1.7 CORS y cabeceras

- `helmet()` activo.
- CORS con **lista explícita** de orígenes (nunca `*`), `credentials: true`, y listas
  explícitas de métodos y cabeceras admitidas (`src/common/config/cors.config.ts`).

---

## 2. Roles efectivos

Los roles **no** se leen de `Usuario.rol` (que es informativo, `PERSONAL`): se derivan de las
membresías activas del usuario en el negocio del contexto
(`src/modules/negocios/service/negocio-roles.service.ts`).

| Rol | Significado |
|-----|-------------|
| `SUPERADMIN` | Administrador **fundador** del negocio. Es un rol **por negocio**, no de plataforma. |
| `ADMINISTRADOR` | Administrador del negocio. |
| `BARBERO` | Barbero del negocio. |

Un usuario sin rol activo en el negocio de la petición recibe **403**.

---

## 3. Sistema y autenticación

| Método | Ruta | Auth | Rol | Cuerpo / Query | Respuesta |
|--------|------|------|-----|----------------|-----------|
| GET | `/` | — | — | — | `200` texto `Hello World!` (health check del proceso; no consulta la base de datos) |
| POST | `/auth/google` | — | — | `{ idToken }` | `200` `{ accessToken, usuario, negocio }` |
| POST | `/auth/refresh` | `JwtSesionGuard` | — | — | `200` token renovado con roles vigentes |
| POST | `/auth/tenant/:slug` | `JwtSesionGuard` | — | — | `200` sesión con el negocio indicado |
| POST | `/auth/clientes/google` | — | — | `{ idToken }` | `200` `{ accessToken, cliente }` |

Reglas:

- `POST /auth/google` da de alta/reutiliza el usuario y calcula los roles **efectivos** en la
  barbería de la petición. Cuenta desactivada o sin perfil activo → **403**.
- `POST /auth/clientes/google` no exige registro previo ni rol: da de alta el cliente de
  forma idempotente por su cuenta de Google y emite un token de **cliente**.
- El ID Token de Google se valida por firma, emisor, audiencia, expiración y correo
  verificado.

---

## 4. Reservas (`/reservas`)

| Método | Ruta | Auth | Rol | Cuerpo / Query | Respuesta |
|--------|------|------|-----|----------------|-----------|
| POST | `/reservas` | `ClienteOpcionalJwtAuthGuard` | — (cliente opcional) | `CrearReservaDto` + `Idempotency-Key` (opcional) | `201` `ReservaCreadaResponseDto` |
| POST | `/reservas/admin` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `CrearReservaAdminDto` | `201` `ReservaCreadaResponseDto` |
| GET | `/reservas/admin` | `JwtAuthGuard` | `SUPERADMIN` | `FiltroReservasAdminDto` (query) | `200` `ReservaAdminDetalleDto[]` |
| GET | `/reservas/admin/:reservaId` | `JwtAuthGuard` | `SUPERADMIN` | — | `200` `ReservaAdminDetalleDto` |
| PATCH | `/reservas/admin/:reservaId` | `JwtAuthGuard` | `SUPERADMIN` | `ModificarReservaDto` | `200` `ReservaModificadaResponseDto` |
| PATCH | `/reservas/admin/:reservaId/cancelar` | `JwtAuthGuard` | `SUPERADMIN` | — | `200` `ReservaCanceladaResponseDto` |
| GET | `/reservas/admin/clientes` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | — | `200` `ReservaAdminDetalleDto[]` |
| PATCH | `/reservas/:reservaId/completar` | `JwtAuthGuard` | `BARBERO`, `ADMINISTRADOR`, `SUPERADMIN` | — | `200` `ReservaCompletadaResponseDto` |
| PATCH | `/reservas/:reservaId/no-show` | `JwtAuthGuard` | `BARBERO`, `ADMINISTRADOR`, `SUPERADMIN` | — | `200` `ReservaNoShowResponseDto` |
| GET | `/reservas/barbero/me` | `JwtAuthGuard` | `BARBERO` | — | `200` `AgendaBarberoResponseDto` |
| GET | `/reservas/barbero/me/agenda` | `JwtAuthGuard` | `BARBERO` | `ConsultaAgendaSemanalDto` | `200` `AgendaSemanalBarberoResponseDto` |
| GET | `/reservas/me` | `ClienteJwtAuthGuard` | — (cliente) | — | `200` `MisReservasResponseDto` |
| GET | `/reservas/me/:reservaId` | `ClienteJwtAuthGuard` | — (cliente) | — | `200` `ReservaClienteDto` |
| PATCH | `/reservas/me/:reservaId` | `ClienteJwtAuthGuard` | — (cliente) | `ModificarReservaDto` | `200` `ReservaModificadaResponseDto` |
| PATCH | `/reservas/me/:reservaId/cancelar` | `ClienteJwtAuthGuard` | — (cliente) | — | `200` `ReservaCanceladaResponseDto` |
| PATCH | `/reservas/invitado/:reservaId` | token de gestión | — | `ModificarReservaDto` + token | `200` `ReservaModificadaResponseDto` |
| PATCH | `/reservas/invitado/:reservaId/cancelar` | token de gestión | — | token | `200` `ReservaCanceladaResponseDto` |

### 4.1 Creación de reserva (`POST /reservas`)

`CrearReservaDto`: `servicioId` (entero ≥ 1), `barberoId` (entero ≥ 1), `fecha`
(`YYYY-MM-DD`), `hora` (`HH:mm`), `nombre` (≤ 100), `apellido` (≤ 100), `telefono` (≤ 30).

- Autenticación **opcional**: con token de cliente la reserva queda vinculada a ese cliente;
  sin token, la reserva es de **invitado** y la respuesta incluye `tokenGestion`.
- `tokenGestion` es un token **secreto** de gestión: el cliente que lo conserve puede
  modificar o cancelar esa reserva por `/reservas/invitado/:reservaId`. Se entrega
  **una sola vez**, en la respuesta de creación.
- En el almacén se guarda cifrado (AES-256-GCM, clave derivada con HKDF de `JWT_SECRET`)
  en `gestionTokenCifrado`, más su hash en `gestionTokenHash` para validar sin descifrar.
- Disponibilidad revalidada **dentro de la misma transacción** que inserta. Ante una
  carrera, el índice UNIQUE `(barberoId, date, startTime, slotActivo)` rechaza la segunda
  inserción (error 1062 en MySQL) y la API responde **409**.
- Estados iniciales: `PENDING`.

### 4.2 Modificación y cancelación por el cliente

Sí: un **cliente autenticado** puede modificar (`PATCH /reservas/me/:reservaId`) y cancelar
(`PATCH /reservas/me/:reservaId/cancelar`) **sus propias** reservas, sin token de gestión.
El guard valida la pertenencia de la reserva al cliente de la sesión; una reserva ajena
responde **404** (no se revela su existencia).

Un invitado usa las rutas `/reservas/invitado/...` con su `tokenGestion`.

### 4.3 Estados de una reserva

`PENDING` → `COMPLETED` / `NO_SHOW` / `CANCELLED`. Cancelar libera la franja
(`slotActivo` pasa a NULL) y la hace reservable de nuevo.

---

## 5. Usuarios y barberos

| Método | Ruta | Auth | Rol | Cuerpo / Query | Respuesta |
|--------|------|------|-----|----------------|-----------|
| POST | `/usuarios/administradores` | `JwtAuthGuard` | `SUPERADMIN` | `CrearAdministradorDto` | `201` administrador creado |
| GET | `/usuarios/administradores` | `JwtAuthGuard` | `SUPERADMIN` | `FiltroAdministradoresDto` | `200` lista |
| PATCH | `/usuarios/administradores/:id/estado` | `JwtAuthGuard` | `SUPERADMIN` | `CambiarEstadoUsuarioDto` | `200` |
| POST | `/usuarios/barberos` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `CrearBarberoDto` | `201` barbero creado |
| GET | `/usuarios/barberos/gestion` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `FiltroBarberosDto` | `200` lista de gestión |
| GET | `/usuarios/barberos` | — | — | `FiltroBarberosDto` | `200` catálogo público |
| PATCH | `/usuarios/barberos/:usuarioId/comision` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `ActualizarComisionDto` (0–100) | `200` |
| PATCH | `/usuarios/barberos/:usuarioId/estado` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `CambiarEstadoUsuarioDto` | `200` |
| POST | `/usuarios/barberos/foto` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | fichero `archivo` | `201` foto del barbero autenticado |
| DELETE | `/usuarios/barberos/foto` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | — | `200` |
| POST | `/usuarios/barberos/:usuarioId/foto` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | fichero `archivo` | `201` foto de un barbero concreto |
| GET | `/usuarios/me` | `JwtAuthGuard` | cualquier sesión de personal | — | `200` `UsuarioPerfilDto` |
| GET | `/usuarios/:usuarioId` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | — | `200` `UsuarioPerfilDto` |
| PATCH | `/usuarios/:usuarioId` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | `ActualizarUsuarioDto` | `200` |
| PATCH | `/usuarios/:usuarioId/estado` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `CambiarEstadoUsuarioDto` | `200` |
| POST | `/usuarios/me/barbero` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | `ConfigurarBarberoDto` | `200` convierte la sesión actual en barbero |
| POST | `/usuarios/:usuarioId/barbero` | `JwtAuthGuard` | `SUPERADMIN` | `ConfigurarBarberoDto` | `200` convierte un usuario en barbero del negocio |
| GET | `/usuarios/simular-error-grave` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` (comprobación explícita) | — | `500` **siempre**, y solo si el simulador está habilitado; en otro caso `404` (sin sesión: `401`) |

Reglas:

- `POST /usuarios/me/barbero` y `POST /usuarios/:usuarioId/barbero` crean el perfil de
  barbero **en el negocio del contexto**, no globalmente.
- `PATCH /usuarios/:usuarioId/estado` cambia el estado **global** del usuario (no por
  negocio); el alcance por negocio se gestiona con las membresías.
- `GET /usuarios/simular-error-grave` (diagnóstico de la cadena de alertas) exige **sesión
  de personal**, **rol de administración** del negocio y **habilitación explícita** por
  entorno (`SIMULADOR_ERROR_HABILITADO=true`). Está **siempre deshabilitado en
  producción** (`NODE_ENV=production`) y, si no está habilitado, responde **404**. Sin
  sesión responde **401**. Un intento no autorizado **no** genera correo de alerta: por
  eso el rol se comprueba de forma explícita y no con `RolesGuard` (que respondería 403, y
  el filtro global envía correo ante todo 403).
- `GET /usuarios/simular-error-grave` está documentado aquí como **cambio de contrato**
  (REQ-009): antes era público y siempre respondía 500.

---

## 6. Servicios (`/servicios`)

| Método | Ruta | Auth | Rol | Cuerpo / Query | Respuesta |
|--------|------|------|-----|----------------|-----------|
| POST | `/servicios` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `CrearServicioDto` | `201` servicio creado |
| GET | `/servicios` | — | — | `FiltroServiciosDto` | `200` catálogo público |
| GET | `/servicios/gestion` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `FiltroServiciosDto` | `200` catálogo de gestión |
| GET | `/servicios/:id` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | — | `200` `ServicioResponseDto` |
| PATCH | `/servicios/:id` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `ActualizarServicioDto` | `200` |
| PATCH | `/servicios/:id/estado` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `CambiarEstadoServicioDto` | `200` |
| GET | `/servicios/barbero/:barberoId` | — | — | — | `200` servicios activos de ese barbero |
| GET | `/servicios/:servicioId/barberos` | — | — | — | `200` `BarberoPorServicioDto[]` |
| POST | `/servicios/:id/foto` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | fichero `archivo` | `201` |
| DELETE | `/servicios/:id/foto` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | — | `200` |

---

## 7. Productos (`/productos`)

| Método | Ruta | Auth | Rol | Cuerpo / Query | Respuesta |
|--------|------|------|-----|----------------|-----------|
| POST | `/productos` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `CrearProductoDto` + fichero `imagen` opcional | `201` producto creado |
| GET | `/productos` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | Query: `nombre` (parcial), `estado` (`ACTIVO`\|`INACTIVO`) | `200` listado administrativo (ACTIVO e INACTIVO) |
| GET | `/productos/catalogo` | — | — | Query: `nombre` (parcial, opcional) | `200` catálogo público de productos ACTIVO |
| GET | `/productos/catalogo/:productoId` | — | — | — | `200` `ProductoCatalogoResponseDto` |
| GET | `/productos/:productoId` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | — | `200` detalle administrativo |
| PATCH | `/productos/:productoId` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `ActualizarProductoDto` + fichero `imagen` opcional | `200` |
| PATCH | `/productos/:productoId/estado` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `CambiarEstadoProductoDto` | `200` |

Reglas del catálogo público:

- El negocio se resuelve por subdominio o `X-Negocio-Slug`; nunca por body ni query.
- Solo se devuelven productos `ACTIVO` del negocio del contexto, ordenados por nombre.
- Los campos públicos son `id`, `nombre`, `descripcion`, `precio` e `imagenUrl`; no se
  exponen `estado` ni fechas de auditoría.
- Un producto inactivo, inexistente o de otro negocio responde **404** con el mismo
  mensaje, para no revelar su existencia.
- Si no hay productos activos, responde `200` con
  `{ "mensaje": "No hay productos disponibles en este momento", "productos": [] }`.
- Sin contexto de negocio responde **403**; con un slug inexistente o inactivo, **404**.

### 7.0 Cambios de contrato (frontend — a partir de esta version)

> **IMPORTANTE PARA EL FRONTEND**: los campos y comportamientos marcados aqui son breaking changes respecto a la version anterior. Actualizar los tipos TypeScript/interfaces del cliente antes de consumir.

**Campos nuevos en `ProductoResponseDto` y `ProductoCatalogoResponseDto`** (todos los endpoints GET de productos):

| Campo | Tipo | Descripcion |
|-------|------|-------------|
| `precioOriginal` | `number` | Precio registrado en BD. Identico a `precio`. Incluido explicitamente para coherencia con `precioFinal`. |
| `precioFinal` | `number` | Precio tras aplicar descuento. Igual a `precioOriginal` cuando no aplica. **Usar este campo para mostrar el precio al cliente**, no `precio`. |
| `descuentoAplicable` | `DescuentoAplicableResponseDto \| null` | Resultado completo de la evaluacion de descuento. `null` cuando `estado === 'SIN_DESCUENTO'`. Presente (con `aplica: false`) para `INACTIVO`, `NO_APLICA_DIA` y `REQUIERE_FECHA`. |

Reglas de enriquecimiento por endpoint:

- **Catalogo publico** (`GET /productos/catalogo`, `GET /productos/catalogo/:id`): evalua el descuento contra la fecha/dia actual en la zona horaria del negocio. Solo productos `ACTIVO`.
- **Vista admin** (`GET /productos`, `GET /productos/:id`): evalua el descuento aunque el producto este `INACTIVO` (el administrador ve el estado del descuento sin importar el estado del producto).
- Sin descuento configurado: `descuentoAplicable: null`, `precioFinal === precioOriginal`.
- Descuento configurado pero no aplica hoy: `descuentoAplicable.aplica === false`, `precioFinal === precioOriginal`.
- Descuento aplicado: `descuentoAplicable.aplica === true`, `precioFinal < precioOriginal`.

**Nuevos parametros de filtrado en `GET /productos` y `GET /productos/catalogo`** (P3):

| Parametro | Tipo | Aplica en | Descripcion |
|-----------|------|-----------|-------------|
| `nombre` | `string` (parcial, case-insensitive) | Ambos endpoints | Filtra productos cuyo nombre contiene la cadena. |
| `estado` | `'ACTIVO' \| 'INACTIVO'` | Solo `GET /productos` (admin) | Filtra por estado. En el catalogo publico se ignora: siempre devuelve `ACTIVO`. |

**Mensaje 409 diferenciado en `POST /productos` y `PATCH /productos/:id`** (P7):

| Situacion | Mensaje HTTP 409 |
|-----------|-----------------|
| Producto ACTIVO con ese nombre ya existe en el negocio | `"Ya existe un producto con este nombre en este negocio"` |
| Producto INACTIVO con ese nombre ya existe en el negocio | `"Ya existe un producto inactivo con ese nombre. Reactivelo o elija otro nombre."` |

---

### 7.1 Descuentos (`/descuentos`)

| Método | Ruta | Auth | Rol | Cuerpo / Query | Respuesta |
|--------|------|------|-----|----------------|-----------|
| GET | `/descuentos` | `JwtAuthGuard` | `SUPERADMIN, ADMINISTRADOR` | — | `200` `ListaDescuentosResponseDto` |
| GET | `/descuentos/aplicable/producto/:productoId` | — (Público de tenant) | Todos | — | `200` `DescuentoAplicableResponseDto` |
| GET | `/descuentos/aplicable/servicio/:servicioId` | — (Público de tenant) | Todos | Query: `fecha` (`YYYY-MM-DD`, opcional) | `200` `DescuentoAplicableResponseDto` |
| POST | `/descuentos/aplicables` | — (Público de tenant) | Todos | `EvaluarDescuentosBatchDto` | `201` `DescuentosBatchResponseDto` |
| POST | `/descuentos` | `JwtAuthGuard` | `SUPERADMIN, ADMINISTRADOR` | `CrearDescuentoDto` | `201` `DescuentoCreadoResponseDto` |
| GET | `/descuentos/:descuentoId` | `JwtAuthGuard` | `SUPERADMIN, ADMINISTRADOR` | — | `200` `DescuentoResponseDto` |
| PATCH | `/descuentos/:descuentoId` | `JwtAuthGuard` | `SUPERADMIN, ADMINISTRADOR` | `ActualizarDescuentoDto` | `200` `DescuentoActualizadoResponseDto` |
| PATCH | `/descuentos/:descuentoId/estado` | `JwtAuthGuard` | `SUPERADMIN, ADMINISTRADOR` | `CambiarEstadoDescuentoDto` | `200` `DescuentoEstadoResponseDto` |

---

#### Cambios de contrato (frontend — a partir de esta versión)

> **IMPORTANTE PARA EL FRONTEND**: los campos y endpoints marcados aquí son breaking changes respecto a la versión anterior. Actualizar los tipos TypeScript/interfaces del cliente antes de consumir.

**Campos nuevos en `DescuentoAplicableResponseDto`** (GET individual y batch):

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `estado` | `'APLICADO' \| 'SIN_DESCUENTO' \| 'INACTIVO' \| 'REQUIERE_FECHA' \| 'NO_APLICA_DIA'` | Discriminador semántico del resultado. Reemplaza la ambigüedad de `aplica: false`. |
| `proximoDiaAplicable` | `WeekDay \| null` | Cuando `estado === 'NO_APLICA_DIA'`, indica el próximo día de la semana en que el descuento aplicará. `null` en todos los demás estados. |

**Campo conservado (backward-compatible)**:

| Campo | Tipo | Nota |
|-------|------|------|
| `aplica` | `boolean` | Se mantiene. Derivado de `estado === 'APLICADO'`. Usar `estado` para lógica nueva. |

**Comportamiento cambiado en `POST /reservas`** (H1 integrado):

| Campo en respuesta | Cambio |
|--------------------|--------|
| `reserva.precioReservado` | Ahora refleja el `precioFinal` con descuento cuando `estado === 'APLICADO'` para la fecha de la cita. Antes siempre usaba el precio base del servicio. |

**Mensajes de error cambiados en `PATCH /descuentos/:id/estado`** (H11):

Cuando `activo: true` falla, el mensaje ahora es específico por causa en lugar del mensaje genérico anterior:

| Causa | Mensaje |
|-------|---------|
| Porcentaje fuera de rango | `"El porcentaje del descuento debe estar entre 1 y 99 con máximo dos decimales para activarlo"` |
| Sin días configurados | `"El descuento no tiene días de semana configurados para activarlo"` |
| Sin producto o servicio | `"El descuento no tiene un elemento (producto o servicio) asociado para activarlo"` |

**Nuevo endpoint `POST /descuentos/aplicables`**:

Evalúa en un único round-trip el descuento aplicable para múltiples productos y servicios.

Cuerpo (`EvaluarDescuentosBatchDto`):
```json
{
  "productoIds": [1, 2],
  "servicioIds": [3, 4],
  "fecha": "2026-11-17"
}
```
Todos los campos son opcionales. `fecha` aplica solo a servicios (`YYYY-MM-DD`).

Respuesta (`DescuentosBatchResponseDto`, status `201`):
```json
{
  "productos": [ /* DescuentoAplicableResponseDto[] */ ],
  "servicios": [ /* DescuentoAplicableResponseDto[] */ ]
}
```
Productos o servicios inexistentes dentro del batch se omiten silenciosamente (no provocan 404 global).

**Cascada soft P2 — desactivar producto desactiva su descuento**:

Cuando `PATCH /productos/:id/estado` recibe `{ estado: 'INACTIVO' }`, todos los descuentos activos asociados a ese producto quedan con `activo: false` de forma automática (fire-and-forget, con log de errores). La reactivación del producto **no** reactiva el descuento; el administrador debe activarlo manualmente.

---

Reglas de visualización de descuento aplicable (HE-10-HU-05):

- **Consulta pública orientada a clientes y catálogo**: permite evaluar si un producto o servicio cuenta con un descuento aplicable para calcular el precio final antes de confirmar la compra o reserva. No exige token JWT; el tenant se resuelve del contexto autorizado (`X-Negocio-Slug` o subdominio).
- **Indicador visible y precio final (CA-01, CA-02, CA-05)**: cuando existe un descuento con `activo: true` y el día evaluado coincide con los `diasSemana` configurados, responde `estado: 'APLICADO'`, `aplica: true`, `porcentajeAplicado: number`, `precioOriginal: number` y `precioFinal: number` calculado mediante `precioOriginal * (1 - porcentaje / 100)` con redondeo a dos decimales.
- **Día no aplicable y descuento inactivo (CA-03, CA-04)**: si el descuento está inactivo devuelve `estado: 'INACTIVO'`; si el día no coincide devuelve `estado: 'NO_APLICA_DIA'` con `proximoDiaAplicable` indicando el siguiente día aplicable. En ambos casos `aplica: false` y `precioFinal: precioOriginal`.
- **Sin descuento configurado**: devuelve `estado: 'SIN_DESCUENTO'`, `aplica: false`, `precioFinal: precioOriginal`.
- **Distinción entre estado registrado y aplicabilidad (CA-06)**: el objeto `descuento` expone la configuración registrada (`{ id, activo, porcentaje, diasSemana }`) para consulta de condiciones, independientemente de si el descuento aplica o no para la fecha/día puntual evaluado.
- **Zona horaria oficial del tenant (CA-07)**:
  - Para **productos**: se evalúa contra la fecha y día actual en la `zonaHoraria` oficial del negocio (ej. `America/Bogota`), nunca UTC ni la hora del cliente/servidor host.
  - Para **servicios**: se evalúa contra la fecha de la cita (`?fecha=YYYY-MM-DD`) interpretada en la `zonaHoraria` del negocio.
- **Servicio sin fecha de cita (CA-08)**: si la consulta de un servicio omite el parámetro `fecha`, devuelve `estado: 'REQUIERE_FECHA'`, `aplica: false`, `diaEvaluado: null`, `porcentajeAplicado: null`, `precioOriginal: number`, `precioFinal: null` y expone las condiciones en `descuento` para que el cliente conozca los días promocionales antes de elegir fecha.
- **Fecha pasada (H9)**: si `fecha` es anterior a la fecha de hoy en la zona horaria del tenant, responde **400 Bad Request**.
- **Aislamiento y errores**: recursos inexistentes, inactivos comercialmente o de otro negocio responden **404 Not Found**. Fechas con formato inválido responden **400 Bad Request**.
- **Coherencia de precio reservado**: el `precioFinal` de `GET /descuentos/aplicable/servicio/:id?fecha=X` y de `POST /descuentos/aplicables` para la misma fecha y servicio es idéntico al `precioReservado` que persiste `POST /reservas` cuando el descuento aplica (invariante verificado por test E2E `multitenant-descuentos-coherencia.e2e-spec.ts`).
- **Deuda técnica registrada (H7)**: `DescuentoRepository.buscarPorElemento` discrimina `productoId` vs `servicioId` mediante un operador ternario sobre `TipoDescuento`. Si el enum se extiende en el futuro con nuevos tipos (ej. `COMBO`, `PACK`), se requerirá refactorizar hacia un switch exhaustivo o fail-fast explícito para no atribuir tipos no soportados a `servicioId` (`// TODO(H7)`).

Reglas de consulta de listado (HE-10-HU-01):

- **Listado general (`GET /descuentos`)**: devuelve todos los descuentos configurados en el negocio activo del contexto autenticado.
- Cada elemento incluye: `id`, `tipo` (`PRODUCTO` o `SERVICIO`), `porcentaje`, `diasSemana` (orden canónico), `activo` (estado registrado) y `elemento` (`id` y `nombre`).
- **Diferenciación del elemento**: el campo `tipo` discrimina explícitamente si se trata de un producto o de un servicio.
- **Listado vacío**: si el negocio no tiene descuentos configurados, responde **200 OK** con `descuentos: []`, `total: 0` y mensaje descriptivo (`"No hay descuentos configurados para este negocio"`), sin generar error técnico ni 404.
- **Aislamiento y permisos**: sólo `ADMINISTRADOR` y `SUPERADMIN` del negocio tienen acceso; `BARBERO` recibe **403 Forbidden** y peticiones sin token reciben **401 Unauthorized**. Las consultas quedan acotadas por tenant desde la base de datos (un administrador de otro negocio solo ve sus propios descuentos).

Reglas de creación (HE-10-HU-02):

- El negocio sale del contexto autorizado; `negocioId` y `activo` en el cuerpo se rechazan
  con **400** por el `ValidationPipe` global.
- Los roles efectivos `SUPERADMIN` y `ADMINISTRADOR` del negocio crean. `BARBERO` recibe **403**.
- El cuerpo identifica **un** elemento: `tipo` (`PRODUCTO` o `SERVICIO`) y `elementoId`.
  El servidor mapea el tipo a `productoId` o `servicioId`; no admite ambos.
- `porcentaje` es numérico, entre **1 y 99** inclusive, con **máximo dos decimales**. Un
  tercer decimal se rechaza con **400**; no se redondea.
- `diasSemana` exige al menos un `WeekDay` válido. Los duplicados se eliminan y la
  respuesta los devuelve en orden canónico.
- Un elemento admite **un único descuento**, esté activo o inactivo. El segundo intento
  responde **409**; la unicidad la impone la base de datos, no solo la comprobación previa.
- El descuento nace **inactivo** (`activo: false`). Crearlo no lo aplica.
- Un producto o servicio inexistente o de otro negocio responde **404** con el mismo
  mensaje, para no revelar su existencia.
- La creación no evalúa precios ni acumula promociones; esa aplicación corresponde a la
  consulta de catálogo/reserva. HU-02 no expone endpoint de cancelación.

Reglas de modificación (HE-10-HU-03):

- **Consulta (`GET /descuentos/:descuentoId`)**: devuelve la configuración completa:
  `porcentaje`, `diasSemana` (en orden canónico), `activo` (estado registrado) y `elemento`
  asociado (`id` y `nombre`). Si el descuento no existe o pertenece a otro negocio, responde **404**
  sin revelar datos ajenos. `BARBERO` recibe **403**.
- **Modificación (`PATCH /descuentos/:descuentoId`)**: actualiza únicamente `porcentaje` y/o
  `diasSemana` sobre el mismo registro en base de datos.
- Conserva el `id` original y la asociación al elemento (`tipo`, `productoId`, `servicioId`) y su
  estado `activo`. No crea registros nuevos ni reubica el descuento a otro elemento o tenant.
- Se debe enviar al menos un campo (`porcentaje` o `diasSemana`); si el cuerpo viene vacío se
  rechaza con **400**.
- `porcentaje` admite entre 1 y 99 con máximo dos decimales; mayor precisión devuelve **400** sin
  redondeo silencioso.
- `diasSemana` exige al menos un día válido. Se normalizan duplicados y se ordenan canónicamente.
- **Validación atómica**: una validación fallida rechaza la petición con **400** y conserva intacta
  la configuración previa en la base de datos, sin modificaciones parciales.
- **Roles autorizados**: tanto `ADMINISTRADOR` como `SUPERADMIN` del negocio pueden consultar y modificar.
  `BARBERO` recibe **403**.
- No existe endpoint de cancelación de modificaciones (ej. `DELETE /descuentos/:id/cancelar` devuelve **404**).
- Modificar un descuento no altera acuerdos, importes ni precios guardados en reservas confirmadas.

Reglas de activación y desactivación (HE-10-HU-04):

- **Cambio de estado (`PATCH /descuentos/:descuentoId/estado`)**: activa o desactiva
  temporalmente un descuento existente dentro del negocio activo.
- Requiere enviar el estado objetivo explícito en el cuerpo: `{ "activo": true }` o `{ "activo": false }`.
  Evita toggles ciegos y opera de manera segura ante reintentos.
- **Idempotencia**: solicitar el estado en el que el descuento ya se encuentra responde **200 OK**
  con el estado y confirmación sin error ni escrituras redundantes.
- **Desactivación (`activo: false`)**: desactiva el beneficio comercial conservando intactos el
  porcentaje, los días aplicables y la asociación al producto o servicio. No altera reservas confirmadas.
- **Activación (`activo: true`)**: activa el descuento únicamente si su configuración registrada
  es válida (porcentaje en rango 1–99 con máx. dos decimales, al menos un día asignado y elemento existente).
  Una configuración inválida responde **400** impidiendo su activación.
- **Unicidad preservada**: un descuento desactivado sigue ocupando la exclusividad sobre su elemento;
  desactivar **no habilita** crear un segundo descuento para el mismo producto o servicio (responde **409**).
- **Roles autorizados**: tanto `ADMINISTRADOR` como `SUPERADMIN` del negocio están facultados para
  activar y desactivar descuentos en su sede. `BARBERO` recibe **403**.
- Petición a descuento inexistente o de otro tenant responde **404** sin filtrar información.

---

## 8. Horarios y disponibilidad

### 8.1 Del barbero autenticado (`/usuarios/me/barbero`)

| Método | Ruta | Auth | Rol | Cuerpo / Query | Respuesta |
|--------|------|------|-----|----------------|-----------|
| GET | `/usuarios/me/barbero/horario-semanal` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | — | `200` `HorarioSemanalResponseDto` |
| PUT | `/usuarios/me/barbero/horario-semanal` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | `ReemplazarHorarioSemanalDto` | `200` `HorarioSemanalResponseDto` |
| GET | `/usuarios/me/barbero/disponibilidad` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | `ConsultaDisponibilidadDto` | `200` `DisponibilidadDetalladaResponseDto` |
| GET | `/usuarios/me/barbero/bloqueos-horario` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | `FiltroBloqueosHorarioDto` | `200` `BloqueoHorarioResponseDto[]` |
| POST | `/usuarios/me/barbero/bloqueos-horario` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | `CrearBloqueoHorarioDto` | `201` `BloqueoHorarioAccionResponseDto` |
| PATCH | `/usuarios/me/barbero/bloqueos-horario/:id` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | `ActualizarBloqueoHorarioDto` | `200` |
| DELETE | `/usuarios/me/barbero/bloqueos-horario/:id` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | — | `200` |
| PATCH | `/usuarios/me/barbero/bloqueos-horario/:id/reactivar` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | — | `200` |

`PUT /horario-semanal` **reemplaza** el conjunto completo: `[{ dia: WeekDay, startTime, endTime }]`.

### 8.2 Disponibilidad pública

| Método | Ruta | Auth | Rol | Query | Respuesta |
|--------|------|------|-----|-------|-----------|
| GET | `/usuarios/barberos/:barberoId/disponibilidad` | — | — | `ConsultaDisponibilidadDto` | `200` `DisponibilidadPublicaResponseDto` |

`ConsultaDisponibilidadDto`: `fecha` (`YYYY-MM-DD`, obligatoria), `servicioId` (entero ≥ 1,
opcional).

**Es informativa**: no reserva ni bloquea la franja. La reserva real se hace en
`POST /reservas`, que revalida dentro de la transacción.

### 8.3 Gestión de horarios de cualquier barbero (`/usuarios/barberos`)

| Método | Ruta | Auth | Rol | Respuesta |
|--------|------|------|-----|-----------|
| GET | `/usuarios/barberos/:barberoId/horario-semanal` | `JwtAuthGuard` | `SUPERADMIN` | `HorarioSemanalResponseDto` |
| PUT | `/usuarios/barberos/:barberoId/horario-semanal` | `JwtAuthGuard` | `SUPERADMIN` | `HorarioSemanalResponseDto` |
| GET | `/usuarios/barberos/:barberoId/bloqueos-horario` | `JwtAuthGuard` | `SUPERADMIN` | `BloqueoHorarioResponseDto[]` |
| POST | `/usuarios/barberos/:barberoId/bloqueos-horario` | `JwtAuthGuard` | `SUPERADMIN` | `BloqueoHorarioAccionResponseDto` |
| PATCH | `/usuarios/barberos/:barberoId/bloqueos-horario/:id` | `JwtAuthGuard` | `SUPERADMIN` | `BloqueoHorarioAccionResponseDto` |
| DELETE | `/usuarios/barberos/:barberoId/bloqueos-horario/:id` | `JwtAuthGuard` | `SUPERADMIN` | `BloqueoHorarioAccionResponseDto` |
| PATCH | `/usuarios/barberos/:barberoId/bloqueos-horario/:id/reactivar` | `JwtAuthGuard` | `SUPERADMIN` | `BloqueoHorarioAccionResponseDto` |

---

## 9. Perfil del negocio (`/perfil-negocio`)

| Método | Ruta | Auth | Rol | Cuerpo | Respuesta |
|--------|------|------|-----|--------|-----------|
| GET | `/perfil-negocio` | — | — | — | `200` `PerfilNegocioPublicoResponseDto` |
| GET | `/perfil-negocio/gestion` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | — | `200` `PerfilNegocioGestionResponseDto` |
| PUT | `/perfil-negocio` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `ActualizarPerfilNegocioDto` | `200` `PerfilNegocioGestionResponseDto` |
| PUT | `/perfil-negocio/referencias` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `ActualizarPerfilNegocioDto` (referencias) | `200` `PerfilNegocioGestionResponseDto` |
| POST | `/perfil-negocio/favicon` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `archivo` (SVG/PNG) | `201` |
| POST | `/perfil-negocio/banner` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `archivo` (PNG) | `201` |
| POST | `/perfil-negocio/logo-blanco` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `archivo` (SVG/PNG) | `201` |
| POST | `/perfil-negocio/logo-negro` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | `archivo` (SVG/PNG) | `201` |
| DELETE | `/perfil-negocio/favicon` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | — | `200` |
| DELETE | `/perfil-negocio/banner` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | — | `200` |
| DELETE | `/perfil-negocio/logo-blanco` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | — | `200` |
| DELETE | `/perfil-negocio/logo-negro` | `JwtAuthGuard` | `SUPERADMIN`, `ADMINISTRADOR` | — | `200` |

Reglas de los recursos de marca:

- Tamaño máximo por tipo en `src/common/config/uploads.config.ts`; formato y SVG con límite
  propio (`LIMITE_BYTES_SVG`, `LIMITE_BYTES_PNG`).
- El tipo real del fichero se valida **por contenido** (`detectar-tipo-archivo.ts`), no por
  extensión.
- Los SVG se **sanean** antes de servirse (`sanitizar-svg.ts`).
- Los ficheros se guardan bajo un directorio **propio del negocio**; el perfil expone
  únicamente la ruta pública del recurso.
- El borrado del fichero es lógica: se limpia la referencia y se elimina el recurso.

---

## 10. WhatsApp (`/whatsapp`)

Todas las rutas exigen `JwtAuthGuard` + rol `SUPERADMIN` o `ADMINISTRADOR`
(decoradores a nivel de controlador).

| Método | Ruta | Cuerpo | Respuesta |
|--------|------|--------|-----------|
| GET | `/whatsapp/status` | — | `200` estado de la sesión y QR |
| POST | `/whatsapp/iniciar` | — | `200` inicia/despierta la sesión |
| POST | `/whatsapp/pausar` | — | `200` pausa la sesión |
| POST | `/whatsapp/desconectar` | — | `200` desvincula la cuenta |
| GET | `/whatsapp/plantillas` | — | `200` plantillas de mensajes |
| PUT | `/whatsapp/plantillas` | `ActualizarPlantillasDto` | `200` |
| POST | `/whatsapp/plantillas/reset` | — | `200` restablece las plantillas por defecto |

Las plantillas de WhatsApp están **aisladas por negocio** (`WhatsAppPlantilla.negocioId`).
Los recordatorios usan `PerfilNegocio.direccion` como dirección canónica, con reserva al
campo heredado `Negocio.direccion` y al valor `negocio_direccion` de la configuración.

---

## 11. Plataforma y Directorio de Negocios (`/plataforma/negocios`)

Gestiona el directorio federado de barberías, la creación de nuevos tenants (*onboarding*) y la conmutación de su estado operativo.

| Método | Ruta | Auth | Rol | Cuerpo | Respuesta |
|--------|------|------|-----|--------|-----------|
| GET | `/plataforma/negocios/publico` | — | — | — | `200` `[NegocioPublicoDto]` (id, nombre, slug, ciudad, logos, frase) |
| GET | `/plataforma/negocios` | `JwtSesionGuard`, `PlataformaAdminGuard` | Personal de plataforma | — | `200` Lista completa con métricas agregadas (barberos, servicios, reservas, clientes) |
| POST | `/plataforma/negocios` | `JwtSesionGuard`, `PlataformaAdminGuard` | Personal de plataforma | `CrearNegocioPlataformaDto` | `201` Alta atómica de sede, perfil y membresía superadmin |
| PATCH | `/plataforma/negocios/:id/estado` | `JwtSesionGuard`, `PlataformaAdminGuard` | Personal de plataforma | `CambiarEstadoNegocioDto` | `200` Conmutación de estado (`ACTIVO` / `INACTIVO`) |

---

## 12. Configuración de Políticas Operativas (`/configuracion/politicas`)

El módulo `src/modules/configuracion` expone los endpoints de gobernanza operativa de la sede (`ConfiguracionPoliticasController`). Permite consultar y actualizar los parámetros que rigen la antelación de cancelaciones, el margen de No-Show y el límite preventivo de turnos diarios por cliente.

* **Guards:** `JwtAuthGuard`, `RolesGuard`
* **Roles Autorizados:** `SUPERADMIN`, `ADMINISTRADOR`
* **Cabecera requerida:** `Authorization: Bearer <token_jwt_negocio>`

---

### 12.1 Obtener Políticas Operativas de Reserva
* **Método y Ruta:** `GET /configuracion/politicas`
* **Descripción:** Obtiene los valores efectivos de las políticas de reserva para el negocio autenticado. Si no se han personalizado, devuelve los valores predeterminados seguros del sistema.
* **Respuesta exitosa (`200 OK`):**
```json
{
  "reservaCancelacionAntelacionMinutos": 60,
  "reservaNoShowToleranciaMinutos": 15,
  "reservaMaxCitasDiariasCliente": 2
}
```

---

### 12.2 Actualizar Políticas Operativas de Reserva
* **Método y Ruta:** `PUT /configuracion/politicas`
* **Descripción:** Actualiza de forma atómica los parámetros de políticas para el negocio autenticado en la tabla `configuraciones_negocio`.
* **Cuerpo de la petición (`Body` JSON):**
```json
{
  "reservaCancelacionAntelacionMinutos": 120,
  "reservaNoShowToleranciaMinutos": 20,
  "reservaMaxCitasDiariasCliente": 3
}
```
* **Validaciones de entrada:**
  * `reservaCancelacionAntelacionMinutos`: Entero opcional entre `0` y `10080` (hasta 7 días).
  * `reservaNoShowToleranciaMinutos`: Entero opcional entre `0` y `240` (hasta 4 horas).
  * `reservaMaxCitasDiariasCliente`: Entero opcional entre `1` y `10`.
* **Respuesta exitosa (`200 OK`):** Retorna el objeto actualizado con los nuevos valores vigentes.

#### Política Pública de Cancelación

* **Método y Ruta:** `GET /configuracion/politicas/publicas` (público, sin autenticación)
* **Descripción:** Devuelve únicamente `reservaCancelacionAntelacionMinutos` para informar al cliente al confirmar su cita o desde el Portal del Cliente.

---

## 13. Fidelización (`/fidelizacion`)

Tarjeta de fidelización **por cliente y barbería** (HE-11) con soporte de **hitos posicionales**, **canje transaccional** por el staff y **vinculación de reservas de invitado**.

- **Endpoints de cliente (`ClienteJwtAuthGuard`):**
  - `GET /fidelizacion/tarjetas/:clienteId`: progreso del ciclo actual (`insignias`, `faltan`, `meta`, `hitos`), `tarjetasCompletadas` y `recompensas` (con `posicion`).
  - `POST /fidelizacion/reservas-invitado/vincular` (`{ reservaId, tokenGestion }`): valida `gestionTokenHash` con `timingSafeEqual`, reasigna `clienteId` y acredita la insignia si la reserva está `COMPLETED`.
- **Endpoints de gestión (`JwtAuthGuard` + `RolesGuard`):**
  - `GET /fidelizacion/configuracion` / `PUT /fidelizacion/configuracion` (`SUPERADMIN`, `ADMINISTRADOR`): configura `meta` (1–100) y arreglo `hitos: [{ posicion, descripcion }]` (`fidelizacion_hitos`).
  - `GET /fidelizacion/recompensas?termino=` (`SUPERADMIN`, `ADMINISTRADOR`, `BARBERO`): busca recompensas y progreso del cliente por teléfono o correo.
  - `PATCH /fidelizacion/recompensas/:recompensaId/canjear` (`SUPERADMIN`, `ADMINISTRADOR`, `BARBERO`): marca una recompensa `DISPONIBLE` como `CANJEADA` de forma atómica.

### 13.1 Consultar mi tarjeta

- **Método y Ruta:** `GET /fidelizacion/tarjetas/:clienteId`
- **Descripción:** devuelve la meta configurada, el progreso del ciclo actual
  ("n de 10"), los ciclos ya completados y las recompensas emitidas.
- **Autorización:** el `clienteId` de la ruta **debe coincidir** con el del
  token; si no, `403`. No existe forma de leer la tarjeta de otra persona.
- **Respuesta exitosa (`200 OK`):**

```json
{
  "clienteId": 7,
  "negocioId": 1,
  "meta": 10,
  "tarjetaActual": { "id": 6, "ciclo": 2, "insignias": 4, "faltan": 6 },
  "tarjetasCompletadas": [
    {
      "ciclo": 1,
      "insignias": 10,
      "completadaEn": "2026-11-20T20:00:00.000Z"
    }
  ],
  "recompensas": [
    {
      "id": 1,
      "ciclo": 1,
      "descripcion": "Corte gratis",
      "estado": "DISPONIBLE",
      "emitidaEn": "2026-11-20T20:00:00.000Z",
      "canjeadaEn": null
    }
  ]
}
```

- **Errores:** `401` sin token de cliente válido; `403` si se pide la tarjeta de
  otra persona o el token pertenece a otra barbería; `404` si el negocio del
  contexto no existe.

### 13.2 Reglas de acreditación (sin endpoint propio)

- La tarjeta se crea de forma idempotente al iniciar sesión y al consultar el
  progreso: un cliente sin visitas ve directamente `0 de 10`.
- Se acredita **una insignia** cuando una reserva pasa a `COMPLETED`. El índice
  único `(negocioId, reservaId)` impide duplicados aunque se reintente.
- `CANCELLED`, `NO_SHOW` y los estados pendientes no acreditan.
- Las reservas de invitado sin vínculo verificado (`googleId`/`usuarioId`) no se
  acreditan hasta HE-11-HU-06.
- Al llegar a la meta se cierra el ciclo, se emite la recompensa y se abre el
  ciclo siguiente en `0`.
- Parámetros por barbería en `configuraciones_negocio`:
  `fidelizacion_insignias_por_tarjeta` (por defecto `10`, rango 1–100),
  `fidelizacion_recompensa_descripcion` y `fidelizacion_hitos` (JSON con premios por posición).

---

## 14. Reportes financieros (`/reportes`)

Reportes de la barbería activa (HE-09). Solo lectura, salvo el registro del pago
de una comisión.

- **Guard:** `JwtAuthGuard` + `RolesGuard`, con la cabecera `X-Negocio-Slug` (o
  subdominio). Todo se acota al `negocioId` del contexto.
- **Ingreso:** `precioReservado` de reservas `COMPLETADAS`, filtradas por `date`
  (día de la cita, `YYYY-MM-DD`, inclusive). `CANCELLED` y `NO_SHOW` no cuentan.
- **Moneda:** `COP`, constante documentada (el esquema no modela moneda).
- **Comisión:** se usa el porcentaje congelado en `porcentajeComisionReserva` al
  completar la reserva. Las completadas antes de HE-09 tienen `NULL` y usan el
  porcentaje vigente del barbero como fallback (ver `DEBT-010`). Importes
  redondeados a 2 decimales.
- **Caja neta:** `totalIngresos - totalComisiones` (comisiones devengadas, ya
  pagadas o no).

| Método | Ruta | Rol | Cuerpo/Query | Respuesta |
|---|---|---|---|---|
| `GET` | `/reportes/ingresos` | `SUPERADMIN`, `ADMINISTRADOR` | `desde`, `hasta`, `barberoId` | `200` `IngresosResponseDto` |
| `GET` | `/reportes/servicios` | `SUPERADMIN`, `ADMINISTRADOR`, `BARBERO` | `desde`, `hasta`, `barberoId` (solo admin), `limite` (1–200, por defecto 50) | `200` `ServiciosResponseDto` |
| `GET` | `/reportes/comisiones` | `SUPERADMIN`, `ADMINISTRADOR` | `desde`, `hasta`, `barberoId` | `200` `ComisionesResponseDto` |
| `POST` | `/reportes/comisiones/pagar` | `SUPERADMIN`, `ADMINISTRADOR` | `{ "reservaId": 42 }` | `200` `PagoComisionResponseDto` |

### 14.1 Ejemplo de liquidación

```json
{
  "moneda": "COP",
  "desde": "2026-11-01",
  "hasta": "2026-11-30",
  "totalIngresos": 500000,
  "totalComisiones": 200000,
  "cajaNeta": 300000,
  "totalPagado": 120000,
  "totalPendiente": 80000,
  "porBarbero": [
    {
      "barberoId": 3,
      "nombre": "Carlos Gómez",
      "porcentaje": 40,
      "ingresos": 500000,
      "comision": 200000,
      "pagado": 120000,
      "pendiente": 80000,
      "reservas": 10
    }
  ],
  "pendientes": [
    {
      "reservaId": 42,
      "fecha": "2026-11-20T00:00:00.000Z",
      "barberoId": 3,
      "barbero": "Carlos Gómez",
      "monto": 20000
    }
  ]
}
```

- **Errores:** `400` si `desde > hasta` o si las fechas no son `YYYY-MM-DD`;
  `403` si el rol no aplica o un barbero pide otro `barberoId`; `404` si la
  reserva del pago no existe en el negocio; `409` si la reserva no está
  `COMPLETED` o la comisión ya fue pagada (candado único
  `(negocioId, reservaId)`).
- `GET /reportes/servicios` expone `estadoComision` (`PAGADA`/`PENDIENTE`) por
  reserva. El `barberoId` del barbero se resuelve desde el token: nunca se acepta
  el de otro usuario.

---

## 15. Calificaciones del servicio (`/calificaciones`)

Valoración de una reserva ya `COMPLETED` por parte del cliente y consulta
administrativa de los resultados.

- **Invitación:** al completar una reserva (`PATCH /reservas/:id/completar`) el
  backend genera un enlace único de un solo uso (`/calificar?token=...&negocio=...`):
  lo incluye dentro del mensaje consolidado de **WhatsApp** (`CITA COMPLETADA`,
  cubriendo también a clientes invitados sin email) y envía un **correo** si el
  cliente tiene email. El envío es *best-effort*: un fallo de SMTP o WhatsApp
  no impide completar la reserva y un reintento no duplica invitaciones ya
  enviadas (`enviadaEn`).
- **Credencial del cliente:** el token de la invitación. No se envían
  `reservaId`, `clienteId` ni `negocioId`: el backend los deriva del token, de
  modo que no se pueden manipular (anti-IDOR).
- **Token:** 32 bytes aleatorios (64 hex). Se guarda **solo su hash SHA-256**.
  Expira según `CALIFICACIONES_TOKEN_EXPIRACION_HORAS` (720 h por defecto, tope
  8760 h), es de un solo uso y una reserva tiene como máximo una invitación.
- **Reglas:** solo reservas `COMPLETED`; una valoración por reserva (índice
  único `(negocioId, reservaId)`); estrellas entero `1..5`; comentario opcional
  de hasta 500 caracteres; fecha de registro generada por el servidor; la
  valoración es inmutable (no hay `PUT`/`DELETE`).

| Método | Ruta | Credencial | Cuerpo/Query | Respuesta |
|---|---|---|---|---|
| `GET` | `/calificaciones/invitacion` | token (`?token=` o `X-Rating-Token`) | — | `200` `ValidacionInvitacionResponseDto` |
| `POST` | `/calificaciones/invitacion` | token (`?token=` o `X-Rating-Token`) | `{ "estrellas": 5, "comentario": "..." }` | `201` `CalificacionRegistradaResponseDto` |
| `GET` | `/calificaciones` | `JwtAuthGuard` + rol admin | `barberoId`, `servicioId`, `reservaId`, `estrellas`, `desde`, `hasta`, `pagina`, `porPagina`, `ordenarPor`, `orden` | `200` `ListadoCalificacionesResponseDto` |
| `GET` | `/calificaciones/estadisticas` | `JwtAuthGuard` + rol admin | `desde`, `hasta` | `200` `EstadisticasGeneralesResponseDto` |
| `GET` | `/calificaciones/estadisticas/barberos` | `JwtAuthGuard` + rol admin | `desde`, `hasta` | `200` `EstadisticasBarberosResponseDto` |
| `GET` | `/calificaciones/estadisticas/servicios` | `JwtAuthGuard` + rol admin | `desde`, `hasta` | `200` `EstadisticasServiciosResponseDto` |
| `GET` | `/calificaciones/:id` | `JwtAuthGuard` + rol admin | — | `200` `CalificacionAdminResponseDto` |

Roles administrativos: `SUPERADMIN` y `ADMINISTRADOR`. Las consultas se acotan
siempre al negocio activo (`X-Negocio-Slug` o subdominio).

### 15.1 Validar una invitación

`GET /calificaciones/invitacion?token=<64 hex>`

```json
{
  "valido": true,
  "reserva": {
    "fecha": "2026-11-20",
    "horaInicio": "15:30",
    "servicio": "Corte clásico",
    "barbero": "Carlos Pérez",
    "negocio": "Barbería Elite VIP"
  },
  "expiraEn": "2027-01-02T15:04:05.000Z",
  "estrellasMaximas": 5
}
```

No incluye nombre, email ni teléfono del cliente.

### 15.2 Registrar la valoración

`POST /calificaciones/invitacion` con `X-Rating-Token: <64 hex>` (o `?token=`):

```json
{ "estrellas": 5, "comentario": "Excelente atención y puntualidad." }
```

Respuesta `201`:

```json
{
  "id": 7,
  "reservaId": 42,
  "estrellas": 5,
  "comentario": "Excelente atención y puntualidad.",
  "creadoEn": "2026-12-03T15:04:05.000Z"
}
```

- `400` token inválido/vencido, reserva no `COMPLETED`, estrellas fuera de rango,
  decimales o comentario de más de 500 caracteres.
- `409` token ya usado, reserva ya calificada o dos peticiones concurrentes
  (el índice único de BD decide).
- Límite de peticiones: `10/min` por IP en `POST`, `30/min` en `GET`.

### 15.3 Estadísticas generales

`GET /calificaciones/estadisticas`

```json
{
  "promedio": 4.62,
  "totalValoraciones": 50,
  "distribucion": {
    "estrellas1": 3,
    "estrellas2": 1,
    "estrellas3": 4,
    "estrellas4": 10,
    "estrellas5": 32
  },
  "reservasCompletadas": 120,
  "reservasCalificadas": 50,
  "reservasPendientes": 70,
  "participacionClientes": 41.67
}
```

- `promedio` es `null` cuando no hay valoraciones; las reservas sin valoración no
  afectan al promedio.
- `participacionClientes` = `reservasCalificadas / reservasCompletadas * 100`,
  redondeado a 2 decimales (`0` si no hay completadas).
- `desde`/`hasta` filtran las valoraciones por `creadoEn` y las reservas
  completadas por `date`.

### 15.4 Estadísticas por barbero y por servicio

`GET /calificaciones/estadisticas/barberos` y
`GET /calificaciones/estadisticas/servicios` devuelven `{ "datos": [...] }` con
`promedio`, `totalValoraciones` y `distribucion` por cada dimensión, ordenados
por promedio descendente. Los nombres se resuelven con una sola consulta
adicional (sin N+1).

### 15.5 Variables de entorno

| Variable | Uso | Defecto |
|---|---|---|
| `CALIFICACIONES_URL_BASE` | Base del formulario público de calificación | `${FRONTEND_URL}/calificar` o `http://localhost:5173/calificar` |
| `CALIFICACIONES_TOKEN_EXPIRACION_HORAS` | Vigencia del enlace en horas | `720` (tope `8760`) |

El backend añade `?token=<token>&negocio=<slug>` a la base configurada; nunca
incluye datos personales en la URL.

---

## 16. Cómo se verificó este documento

- Rutas, guards y roles: extraídos de los 18 controladores del proyecto
  (`src/app.controller.ts`, `src/auth/**`, `src/modules/**`): **91 rutas** en el código
  (87 previas + 4 de `src/modules/reportes/controller/reportes.controller.ts`).
- OpenAPI: `docs/api/openapi.json` refleja el contrato anterior (87 operaciones).
  Regenerar con `npm run openapi:export` al publicar HE-09; no se regeneró en esta
  sesión.
- Formato de error: `src/logger/all-exceptions.filter.ts`.
- Resolución de tenant: `src/modules/negocios/service/negocio-resolucion.service.ts` y
  `src/modules/negocios/middleware/negocio-contexto.middleware.ts`.
- Códigos de dominio: `src/common/exceptions/domain-conflict.exception.ts`.
- Descuentos: `src/modules/descuentos/controller/descuentos.controller.ts`,
  `src/modules/descuentos/service/descuento.service.ts`,
  `src/modules/descuentos/repository/descuento.repository.ts`.
- Fidelización: `src/modules/fidelizacion/controller/fidelizacion.controller.ts`,
  `src/modules/fidelizacion/service/fidelizacion.service.ts`,
  `src/modules/fidelizacion/repository/fidelizacion.repository.ts`.
- Reportes: `src/modules/reportes/controller/reportes.controller.ts`,
  `src/modules/reportes/service/reportes.service.ts`,
  `src/modules/reportes/repository/reportes.repository.ts`.
- Calificaciones: `src/modules/calificaciones/**`, migración
  `prisma/migrations/20261203120000_agregar_calificaciones_servicio/` y pruebas
  `src/modules/calificaciones/**/*.spec.ts` +
  `test/multitenant-calificaciones.e2e-spec.ts`.
- Idempotencia y cifrado del token: `src/modules/reservas/service/reservas.service.ts`,
  `src/modules/reservas/repository/reservas.repository.ts`,
  `prisma/schema.prisma`.
- Reglas de disponibilidad: `src/modules/horarios/service/disponibilidad.service.ts` y
  `src/modules/horarios/strategies/`.
- Swagger: `src/main.ts` (`SwaggerModule.setup('api/docs', ...)`).
