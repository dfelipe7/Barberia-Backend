# 🗄️ Diccionario de Datos & Modelo Entidad-Relación (DER)

> **Sistema:** Barbería VIP SaaS — Plataforma Multitenant de Gestión y Agendamiento  
> **Motor de Base de Datos:** MariaDB / MySQL 8.0 (`READ COMMITTED`)  
> **ORM de Acceso:** Prisma Client 7.x con Extensiones de Aislamiento  
> **Estándar:** IEEE 1063 / Arc42 §5 (Persistencia)

---

## 1. 🗺️ Diagrama Entidad-Relación (ERD)

```mermaid
erDiagram
    NEGOCIO ||--o| PERFIL_NEGOCIO : "tiene (1:1)"
    NEGOCIO ||--o{ RED_SOCIAL_NEGOCIO : "posee (1:N)"
    NEGOCIO ||--o{ ADMINISTRADOR : "asigna (1:N)"
    NEGOCIO ||--o{ BARBERO : "contrata (1:N)"
    NEGOCIO ||--o{ CLIENTE : "registra (1:N)"
    NEGOCIO ||--o{ SERVICIO : "publica (1:N)"
    NEGOCIO ||--o{ PRODUCTO : "comercializa (1:N)"
    NEGOCIO ||--o{ DESCUENTO : "aplica (1:N)"
    PRODUCTO ||--o{ DESCUENTO : "promocion (1:N)"
    SERVICIO ||--o{ DESCUENTO : "promocion (1:N)"
    NEGOCIO ||--o{ BARBERO_SERVICIO : "contextualiza (1:N)"
    NEGOCIO ||--o{ BARBER_WEEKLY_SLOT : "horario (1:N)"
    NEGOCIO ||--o{ BARBER_SCHEDULE_BLOCK : "bloqueos (1:N)"
    NEGOCIO ||--o{ GENERAL_CLOSURE : "cierres (1:N)"
    NEGOCIO ||--o{ RESERVATION : "procesa (1:N)"
    NEGOCIO ||--o{ CONFIGURACION_NEGOCIO : "parametriza (1:N)"
    NEGOCIO ||--o{ WHATSAPP_PLANTILLA : "personaliza (1:N)"
    NEGOCIO ||--o{ TARJETA_FIDELIZACION : "fideliza (1:N)"
    NEGOCIO ||--o{ INSIGNIA : "acredita (1:N)"
    NEGOCIO ||--o{ RECOMPENSA : "premia (1:N)"
    CLIENTE ||--o{ TARJETA_FIDELIZACION : "posee (1:N)"
    TARJETA_FIDELIZACION ||--o{ INSIGNIA : "acumula (1:N)"
    TARJETA_FIDELIZACION ||--o| RECOMPENSA : "genera (1:1)"
    RESERVATION ||--o| INSIGNIA : "acredita (1:1)"
    RESERVATION ||--o| CALIFICACION_SERVICIO : "califica (1:1)"
    RESERVATION ||--o| TOKEN_CALIFICACION : "invita (1:1)"
    NEGOCIO ||--o{ CALIFICACION_SERVICIO : "registra (1:N)"
    NEGOCIO ||--o{ TOKEN_CALIFICACION : "emite (1:N)"

    USUARIO ||--o{ ADMINISTRADOR : "identidad (1:N)"
    USUARIO ||--o{ BARBERO : "identidad (1:N)"
    USUARIO ||--o{ CLIENTE : "vinculo_opcional (1:N)"

    BARBERO ||--o{ BARBERO_SERVICIO : "capacitado_en (1:N)"
    SERVICIO ||--o{ BARBERO_SERVICIO : "asignado_a (1:N)"

    BARBERO ||--o{ BARBER_WEEKLY_SLOT : "jornada (1:N)"
    BARBERO ||--o{ BARBER_SCHEDULE_BLOCK : "excepciones (1:N)"
    BARBERO ||--o{ RESERVATION : "atiende (1:N)"

    SERVICIO ||--o{ RESERVATION : "prestado_en (1:N)"
    CLIENTE ||--o{ RESERVATION : "titular_de (1:N)"

    CONFIGURACION_SISTEMA {
        int id PK
        string clave UK
        string valor
        string tipo
    }
```

---

## 2. 📑 Catálogo de Tipos Enumerados (Enums)

| Enum | Valores Permitidos | Propósito Arquitectónico |
| :--- | :--- | :--- |
| **`EstadoNegocio`** | `ACTIVO`, `INACTIVO` | Permite suspender una barbería sin borrar su histórico de datos. |
| **`EstadoUsuario`** | `ACTIVO`, `INACTIVO` | Estado operativo de cuentas de usuario y membresías de staff. |
| **`RolUsuario`** | `SUPERADMIN`, `PERSONAL` | Clasificación global heredada. Los roles reales derivan de `Administrador.superadmin` y perfiles por sede. |
| **`TipoRedSocial`** | `TIKTOK`, `FACEBOOK`, `INSTAGRAM`, `WHATSAPP`, `OTRO` | Identificador de canales sociales públicos de la sede. |
| **`EstadoServicio`** | `ACTIVO`, `INACTIVO` | Publicación del servicio en catálogo y portal de reservas. |
| **`EstadoProducto`** | `ACTIVO`, `INACTIVO` | Estado comercial del producto en el catálogo y portal de venta. |
| **`TipoDescuento`** | `PRODUCTO`, `SERVICIO` | Tipo de entidad sobre la que aplica la reducción porcentual (HE-10). |
| **`WeekDay`** | `MONDAY`, `TUESDAY`, `WEDNESDAY`, `THURSDAY`, `FRIDAY`, `SATURDAY`, `SUNDAY` | Días de la semana para matrices de horario laboral. |
| **`ScheduleBlockStatus`**| `ACTIVE`, `REACTIVATED`, `CANCELLED` | Historial de bloqueos de tiempo sin borrado físico. |
| **`ScheduleBlockReason`**| `PERSONAL`, `MEDICAL`, `VACATION`, `OTHER` | Motivo de auditoría del bloqueo de agenda del barbero. |
| **`ReservationStatus`** | `PENDING`, `CONFIRMED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `NO_SHOW` | Ciclo de vida de la cita. Solo `CANCELLED` libera la franja horaria. |
| **`TipoConfiguracion`** | `TEXTO`, `NUMERO`, `BOOLEANO`, `JSON` | Tipado de validación segura para valores en tablas de configuración. |
| **`EstadoTarjetaFidelizacion`** | `ACTIVA`, `COMPLETADA` | Ciclo abierto (acumula insignias) o cerrado (conserva historial y recompensa) — HE-11. |
| **`EstadoRecompensa`** | `DISPONIBLE`, `CANJEADA` | Estado del beneficio emitido al completar una tarjeta; el canje aún no existe (`DEBT-009`). |

---

## 3. 📖 Diccionario Detallado de Tablas

### 3.1 `negocios` (Modelo: `Negocio`)
Entidad raíz del multitenancy. Representa cada barbería o salón independiente.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único interno del negocio. |
| `slug` | `VARCHAR(63)` | No | **UK** | — | Identificador público para URLs (`/:slug`) y cabecera `X-Negocio-Slug`. |
| `nombre` | `VARCHAR(150)`| No | — | — | Nombre comercial de la barbería. |
| `estado` | `ENUM` | No | — | `'ACTIVO'` | Estado operativo (`ACTIVO`, `INACTIVO`). |
| `zonaHoraria` | `VARCHAR(64)` | No | — | `'America/Bogota'` | Zona horaria para cálculo de citas y recordatorios. |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Marca de tiempo de registro. |
| `actualizadoEn`| `DATETIME(3)` | No | — | `AUTO UPDATE` | Última actualización de metadatos. |

---

### 3.2 `perfiles_negocio` (Modelo: `PerfilNegocio`)
Identidad visual, branding y geolocalización pública de la barbería (Relación 1:1 con `Negocio`).

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único del perfil. |
| `negocioId` | `INT` | No | **UK / FK** | — | Referencia obligatoria a `negocios.id` (`ON DELETE CASCADE`). |
| `frasePrincipal` | `VARCHAR(200)`| Sí | — | `NULL` | Lema o descriptor comercial para la portada. |
| `temaKey` | `VARCHAR(50)` | Sí | — | `'clasico-azul'` | Identificador del tema visual activo en el frontend. |
| `faviconUrl` | `VARCHAR(500)`| Sí | — | `NULL` | Ruta o URL al favicon de la pestaña. |
| `bannerUrl` | `VARCHAR(500)`| Sí | — | `NULL` | Ruta o URL al banner horizontal de cabecera. |
| `logoBlancoUrl` | `VARCHAR(500)`| Sí | — | `NULL` | Logo en color blanco para fondos oscuros. |
| `logoNegroUrl` | `VARCHAR(500)`| Sí | — | `NULL` | Logo en color negro para fondos claros. |
| `direccion` | `VARCHAR(200)`| Sí | — | `NULL` | Dirección física legible del establecimiento. |
| `ciudad` | `VARCHAR(120)`| Sí | — | `NULL` | Municipio o ciudad de ubicación. |
| `departamento` | `VARCHAR(120)`| Sí | — | `NULL` | Departamento o estado de ubicación. |
| `referencia` | `VARCHAR(200)`| Sí | — | `NULL` | Indicaciones adicionales para clientes. |
| `latitud` | `DECIMAL(10,7)`| Sí | — | `NULL` | Coordenada GPS de latitud (~1 cm de precisión). |
| `longitud` | `DECIMAL(10,7)`| Sí | — | `NULL` | Coordenada GPS de longitud (~1 cm de precisión). |
| `createdAt` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `updatedAt` | `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de actualización. |

---

### 3.3 `redes_sociales_negocio` (Modelo: `RedSocialNegocio`)
Canales oficiales y redes sociales públicas de la barbería.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador del registro. |
| `negocioId` | `INT` | No | **FK / UK2`| — | Referencia a `negocios.id` (`ON DELETE CASCADE`). |
| `tipo` | `ENUM` | No | **UK1** | — | Red (`TIKTOK`, `FACEBOOK`, `INSTAGRAM`, `WHATSAPP`, `OTRO`). |
| `nombre` | `VARCHAR(80)` | No | **UK1** | — | Nombre de la red o etiqueta personalizada. |
| `url` | `VARCHAR(500)`| No | — | — | Enlace directo al perfil o chat. |
| `orden` | `INT` | No | — | `0` | Secuencia de presentación visual en la UI. |
| `activo` | `TINYINT(1)` | No | — | `1` (`true`) | Estado de visibilidad pública. |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `actualizadoEn`| `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de modificación. |

* **Restricción UNIQUE 1:** `(negocioId, tipo, nombre)` (Impide duplicar redes predefinidas en una misma sede).
* **Restricción UNIQUE 2:** `(negocioId, id)` (Destino para claves foráneas compuestas).
* **Índice:** `(negocioId, activo, orden)`.

---

### 3.4 `Usuario` (Modelo: `Usuario`)
Identidad global de la persona en la plataforma SaaS. Desacoplada de las sedes.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único global de la persona. |
| `googleId` | `VARCHAR(191)`| Sí | **UK** | `NULL` | Claim `sub` criptográfico inmutable de Google OAuth. |
| `email` | `VARCHAR(191)`| No | **UK** | — | Correo electrónico principal verificado. |
| `nombre` | `VARCHAR(191)`| No | — | — | Nombre de pila. |
| `apellido` | `VARCHAR(191)`| No | — | — | Apellido. |
| `rol` | `ENUM` | No | — | — | Rol informativo global (`SUPERADMIN`, `PERSONAL`). |
| `estado` | `ENUM` | No | — | `'ACTIVO'` | Estado de la cuenta (`ACTIVO`, `INACTIVO`). |

---

### 3.5 `Administrador` (Modelo: `Administrador`)
Membresía que confiere privilegios administrativos a un `Usuario` dentro de un `Negocio`.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador de la membresía. |
| `usuarioId` | `INT` | No | **FK / UK1**| — | Referencia al usuario global `Usuario.id`. |
| `negocioId` | `INT` | No | **FK / UK1**| — | Referencia al negocio `negocios.id` (`ON DELETE RESTRICT`). |
| `estado` | `ENUM` | No | — | `'ACTIVO'` | Estado operativo dentro de la sede (`ACTIVO`, `INACTIVO`). |
| `superadmin` | `TINYINT(1)` | No | — | `0` (`false`) | `true` = Superadmin de esta sede; `false` = Administrador. |

* **Restricción UNIQUE 1:** `(negocioId, usuarioId)` (Una persona solo tiene un rol de admin por sede).
* **Restricción UNIQUE 2:** `(negocioId, id)` (Clave compuesta multitenant).

---

### 3.6 `Barbero` (Modelo: `Barbero`)
Membresía y perfil profesional de un barbero asignado a una barbería.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador del barbero. |
| `usuarioId` | `INT` | No | **FK / UK1**| — | Referencia al usuario global `Usuario.id`. |
| `negocioId` | `INT` | No | **FK / UK1**| — | Referencia a la sede `negocios.id` (`ON DELETE RESTRICT`). |
| `telefono` | `VARCHAR(191)`| No | — | — | Teléfono de contacto operativo del barbero. |
| `porcentajeComision`| `DECIMAL(5,2)`| No | — | — | Porcentaje de comisión por servicio (ej. `45.50`%). |
| `fotoUrl` | `VARCHAR(500)`| Sí | — | `NULL` | Foto de perfil profesional para el catálogo. |
| `estado` | `ENUM` | No | — | `'ACTIVO'` | Estado laboral en la sede (`ACTIVO`, `INACTIVO`). |

* **Restricción UNIQUE 1:** `(negocioId, usuarioId)`.
* **Restricción UNIQUE 2:** `(negocioId, id)`.

---

### 3.7 `Cliente` (Modelo: `Cliente`)
Ficha del cliente (autenticado o invitado) con ámbito exclusivo por sede.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador del cliente. |
| `nombre` | `VARCHAR(191)`| No | — | — | Nombre del cliente (obligatorio en invitados). |
| `apellido` | `VARCHAR(191)`| Sí | — | `NULL` | Apellido del cliente. |
| `telefono` | `VARCHAR(191)`| Sí | — | `NULL` | Teléfono de contacto para notificaciones WhatsApp. |
| `googleId` | `VARCHAR(191)`| Sí | **UK1** | `NULL` | `sub` de Google OAuth2 para clientes recurrentes. |
| `email` | `VARCHAR(191)`| Sí | — | `NULL` | Correo electrónico de contacto. |
| `usuarioId` | `INT` | Sí | **FK / UK2**| `NULL` | Vínculo opcional a `Usuario.id` (`ON DELETE SET NULL`). |
| `negocioId` | `INT` | No | **FK / UK1**| — | Referencia al negocio `negocios.id` (`ON DELETE RESTRICT`). |

* **Restricción UNIQUE 1:** `(negocioId, googleId)`.
* **Restricción UNIQUE 2:** `(negocioId, usuarioId)`.
* **Restricción UNIQUE 3:** `(negocioId, id)`.

---

### 3.8 `Servicio` (Modelo: `Servicio`)
Catálogo de servicios y precios ofrecidos por cada barbería.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador del servicio. |
| `nombre` | `VARCHAR(100)`| No | **UK1** | — | Nombre comercial del corte o servicio. |
| `descripcion` | `TEXT` | Sí | — | `NULL` | Detalle o beneficios del servicio. |
| `precio` | `DECIMAL(10,2)`| No | — | — | Precio oficial en moneda local. |
| `duracionMinutos`| `INT` | No | — | — | Duración en minutos (base para cálculo de slots). |
| `fotoUrl` | `VARCHAR(500)`| Sí | — | `NULL` | Fotografía de catálogo. |
| `estado` | `ENUM` | No | — | `'ACTIVO'` | Estado de publicación (`ACTIVO`, `INACTIVO`). |
| `negocioId` | `INT` | No | **FK / UK1**| — | Referencia a `negocios.id` (`ON DELETE RESTRICT`). |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `actualizadoEn`| `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de actualización. |

* **Restricción UNIQUE 1:** `(negocioId, nombre)` (Impide nombres duplicados en la misma sede).
* **Restricción UNIQUE 2:** `(negocioId, id)`.

---

### 3.9 `BarberoServicio` (Modelo: `BarberoServicio`)
Tabla intermedia muchos a muchos que vincula qué barberos prestan qué servicios.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `barberoId` | `INT` | No | **PK / FK1**| — | Barbero capacitado (`ON DELETE CASCADE`). |
| `servicioId` | `INT` | No | **PK / FK2**| — | Servicio habilitado (`ON DELETE CASCADE`). |
| `negocioId` | `INT` | No | **FK3** | — | Referencia obligatoria a `negocios.id`. |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de vinculación. |

* **Llave Primaria Compuesta:** `PRIMARY KEY (barberoId, servicioId)`.
* **Claves Foráneas Compuestas:** `(negocioId, barberoId) -> Barbero(negocioId, id)` y `(negocioId, servicioId) -> Servicio(negocioId, id)`.

---

### 3.10 `barber_weekly_slots` (Modelo: `BarberWeeklySlot`)
Plantilla de franjas de disponibilidad semanal fija de cada barbero.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador de la franja. |
| `barberoId` | `INT` | No | **FK / UK1**| — | Barbero titular. |
| `negocioId` | `INT` | No | **FK** | — | Sede a la que pertenece la franja. |
| `dayOfWeek` | `ENUM` | No | **UK1** | — | Día de la semana (`MONDAY` a `SUNDAY`). |
| `startTime` | `VARCHAR(5)` | No | **UK1** | — | Hora de inicio en formato `HH:mm`. |
| `endTime` | `VARCHAR(5)` | No | — | — | Hora de finalización en formato `HH:mm`. |
| `active` | `TINYINT(1)` | No | — | `1` (`true`) | Estado de la franja laboral. |
| `createdAt` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `updatedAt` | `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de actualización. |

* **Restricción UNIQUE 1:** `(barberoId, dayOfWeek, startTime)`.

---

### 3.11 `barber_schedule_blocks` (Modelo: `BarberScheduleBlock`)
Excepciones temporales, descansos y bloqueos de agenda de un barbero.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador del bloqueo. |
| `barberoId` | `INT` | No | **FK** | — | Barbero afectado. |
| `negocioId` | `INT` | No | **FK** | — | Sede del bloqueo. |
| `date` | `DATE` | No | — | — | Fecha calendario del bloqueo. |
| `startTime` | `VARCHAR(5)` | No | — | — | Hora de inicio (`HH:mm`). |
| `endTime` | `VARCHAR(5)` | No | — | — | Hora de fin (`HH:mm`). |
| `reason` | `ENUM` | Sí | — | `NULL` | Motivo (`PERSONAL`, `MEDICAL`, `VACATION`, `OTHER`). |
| `notes` | `TEXT` | Sí | — | `NULL` | Observaciones internas. |
| `status` | `ENUM` | No | — | `'ACTIVE'` | Estado (`ACTIVE`, `REACTIVATED`, `CANCELLED`). |
| `reactivatedAt`| `DATETIME(3)`| Sí | — | `NULL` | Fecha de reactivación si fue cancelado. |
| `reactivatedBy`| `INT` | Sí | — | `NULL` | ID del usuario que reactivó el bloqueo. |
| `createdAt` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `updatedAt` | `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de modificación. |

---

### 3.12 `general_closures` (Modelo: `GeneralClosure`)
Cierres generales programados para toda la barbería (feriados, festivos o remodelaciones).

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador del cierre. |
| `negocioId` | `INT` | No | **FK** | — | Negocio afectado. |
| `date` | `DATE` | No | — | — | Fecha calendario del cierre. |
| `startTime` | `VARCHAR(5)` | Sí | — | `NULL` | Hora inicial si es cierre parcial. |
| `endTime` | `VARCHAR(5)` | Sí | — | `NULL` | Hora final si es cierre parcial. |
| `allDay` | `TINYINT(1)` | No | — | `0` (`false`) | `true` = Cierre total de 24 horas. |
| `reason` | `TEXT` | No | — | — | Motivo público del cierre. |
| `active` | `TINYINT(1)` | No | — | `1` (`true`) | Estado del cierre. |

---

### 3.13 `reservations` (Modelo: `Reservation`)
Motor transaccional de citas. Diseñado con columna generada para control de concurrencia atómico.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único de la reserva. |
| `barberoId` | `INT` | No | **FK / UK1**| — | Barbero que prestará el servicio. |
| `servicioId` | `INT` | No | **FK** | — | Servicio a prestar. |
| `clienteId` | `INT` | No | **FK** | — | Cliente titular de la cita. |
| `negocioId` | `INT` | No | **FK / UK2**| — | Sede en la que se agenda la cita. |
| `date` | `DATE` | No | **UK1** | — | Fecha de la cita en hora de la sede. |
| `dayOfWeek` | `ENUM` | No | — | — | Día de la semana desnormalizado para consultas. |
| `startTime` | `VARCHAR(5)` | No | **UK1** | — | Hora de inicio (`HH:mm`). |
| `endTime` | `VARCHAR(5)` | No | — | — | Hora estimada de fin (`HH:mm`). |
| `status` | `ENUM` | No | — | `'PENDING'` | Estado (`PENDING`, `CONFIRMED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`). |
| `precioReservado`| `DECIMAL(10,2)`| Sí| — | `NULL` | Snapshot del precio al momento de reservar. |
| `porcentajeComisionReserva`| `DECIMAL(5,2)`| Sí| — | `NULL` | HE-09: comisión vigente congelada al completar. `NULL` en reservas previas a HE-09 (fallback al porcentaje actual, `DEBT-010`). |
| `gestionTokenHash`| `VARCHAR(255)`| Sí| — | `NULL` | Hash criptográfico del token de invitado para validación constante. |
| `gestionTokenCifrado`| `VARCHAR(255)`| Sí| — | `NULL` | Token de invitado cifrado (AES-256-GCM) para idempotencia. |
| `recordatorioEnviado`| `TINYINT(1)`| No| — | `0` (`false`)| Flag de control para recordatorio automático por WhatsApp. |
| `idempotencyKey`| `VARCHAR(64)` | Sí | **UK2** | `NULL` | Clave de idempotencia HTTP (`Idempotency-Key`). |
| `slotActivo` | `TINYINT` | Sí | **UK1** | `GENERATED` | `1` si el estado ocupa franja, `NULL` si `CANCELLED`. |
| `createdAt` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `updatedAt` | `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de actualización. |

* **Índice UNIQUE Anti-Colisión (Double-Booking):**  
  `UNIQUE (barberoId, date, startTime, slotActivo)`  
  *Garantía Matemática:* En MySQL/MariaDB los valores `NULL` no colisionan. Por tanto, pueden coexistir infinitas reservas `CANCELLED` (`slotActivo = NULL`) en una franja, pero **solo una activa** (`slotActivo = 1`), permitiendo la re-reserva atómica.
* **Índice UNIQUE de Idempotencia:** `(negocioId, idempotencyKey)`.
* **Índice de reportes (HE-09):** `(negocioId, status, date)` (filtro de reservas completadas por rango).

---

### 3.14 `whatsapp_plantillas` (Modelo: `WhatsAppPlantilla`)
Plantillas de mensajes automáticos (confirmación y recordatorio) con soporte dual (Global y Tenant).

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador de la plantilla. |
| `tipo` | `VARCHAR(50)` | No | **UK1** | — | Tipo de evento (`CONFIRMACION`, `RECORDATORIO`). |
| `mensaje` | `TEXT` | No | — | — | Cuerpo del mensaje con variables (`{cliente}`, `{hora}`, etc.). |
| `activo` | `TINYINT(1)` | No | — | `1` (`true`) | Estado de habilitación. |
| `negocioId` | `INT` | Sí | **FK / UK1**| `NULL` | Sede dueña (`NULL` = Plantilla global de plataforma). |
| `claveGlobal` | `VARCHAR(50)` | Sí | **UK2** | `GENERATED` | Columna generada: contiene `tipo` si `negocioId` es `NULL`. |
| `createdAt` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de registro. |
| `updatedAt` | `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de modificación. |

* **Restricción UNIQUE 1:** `(negocioId, tipo)`.
* **Restricción UNIQUE 2:** `(claveGlobal)` (Garantiza como máximo una plantilla global por tipo).

---

### 3.15 `configuraciones_sistema` (Modelo: `ConfiguracionSistema`)
Parámetros globales de la plataforma SaaS (Ámbito Plataforma).

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único. |
| `clave` | `VARCHAR(100)`| No | **UK** | — | Nombre único de la variable del sistema. |
| `valor` | `TEXT` | No | — | — | Contenido serializado como texto. |
| `tipo` | `ENUM` | No | — | `'TEXTO'` | Tipado de deserialización (`TEXTO`, `NUMERO`, `BOOLEANO`, `JSON`). |
| `descripcion` | `VARCHAR(255)`| Sí | — | `NULL` | Explicación del parámetro. |
| `editable` | `TINYINT(1)` | No | — | `1` (`true`) | Si puede modificarse desde la UI administrativa. |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `actualizadoEn`| `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de actualización. |

---

### 3.16 `configuraciones_negocio` (Modelo: `ConfiguracionNegocio`)
Políticas operativas por barbería (Ámbito Tenant: antelación de cancelación, tolerancia de inasistencias).

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador del parámetro. |
| `negocioId` | `INT` | No | **FK / UK** | — | Referencia al negocio titular (`ON DELETE CASCADE`). |
| `clave` | `VARCHAR(100)`| No | **UK** | — | Clave del parámetro (ej. `reserva_cancelacion_antelacion_minutos`). |
| `valor` | `TEXT` | No | — | — | Valor del parámetro para esta sede. |
| `tipo` | `ENUM` | No | — | `'TEXTO'` | Tipo de dato esperado para validación estricta. |
| `descripcion` | `VARCHAR(255)`| Sí | — | `NULL` | Descripción operativa. |
| `editable` | `TINYINT(1)` | No | — | `1` (`true`) | Flag de edición. |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `actualizadoEn`| `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de actualización. |

* **Restricción UNIQUE:** `(negocioId, clave)` (Cada sede tiene su propio valor independiente para una misma clave).

---

### 3.17 `productos` (Modelo: `Producto`)
Artículos y productos del catálogo comercial de la barbería (HE-03). Aislamiento multitenant por `negocioId`.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único del producto. |
| `negocioId` | `INT` | No | **FK / UK** | — | Negocio dueño del producto (`ON DELETE RESTRICT`). |
| `nombre` | `VARCHAR(100)`| No | **UK** | — | Nombre comercial del artículo (único por negocio). |
| `descripcion` | `TEXT` | Sí | — | `NULL` | Características, beneficios o modo de uso del producto. |
| `precio` | `DECIMAL(10,2)`| No | — | — | Precio de venta al público en moneda local (mayor a 0). |
| `imagenUrl` | `VARCHAR(500)`| Sí | — | `NULL` | Ruta relativa a la fotografía del producto almacenada en el servidor. |
| `estado` | `ENUM` | No | — | `'ACTIVO'` | Estado comercial (`ACTIVO`, `INACTIVO`). |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha y hora de registro. |
| `actualizadoEn`| `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha y hora de última modificación. |

* **Restricción UNIQUE:** `(negocioId, nombre)` (Garantiza que una barbería no pueda registrar dos productos con el mismo nombre).
* **Índice Compuesto 1:** `(negocioId, creadoEn, id)` (Optimiza el listado administrativo ordenado por fecha de creación).
* **Índice Compuesto 2:** `(negocioId, estado, nombre, id)` (Optimiza el catálogo público filtrado por estado `ACTIVO` y ordenado por nombre).

---

---

### 3.18 `descuentos` (Modelo: `Descuento`)
Promociones y reducciones porcentuales aplicadas a productos o servicios específicos de la sede (HE-10). Aislamiento multitenant por `negocioId`.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único del descuento. |
| `negocioId` | `INT` | No | **FK** | — | Negocio dueño de la promoción (`ON DELETE RESTRICT`). |
| `tipo` | `ENUM` | No | — | — | Clasificación del descuento (`PRODUCTO` o `SERVICIO`). |
| `productoId` | `INT` | Sí | **FK / UK** | `NULL` | Producto beneficiado (si `tipo = PRODUCTO`). `ON DELETE RESTRICT`. |
| `servicioId` | `INT` | Sí | **FK / UK** | `NULL` | Servicio beneficiado (si `tipo = SERVICIO`). `ON DELETE RESTRICT`. |
| `porcentaje` | `DECIMAL(4,2)`| No | — | — | Porcentaje de descuento aplicable (entre 0.01 y 100.00). |
| `diasSemana` | `JSON` | No | — | — | Array JSON con días habilitados (ej. `[1,2,3,4,5]`, domingo=0). |
| `activo` | `BOOLEAN` | No | — | `false` | Estado operativo de la promoción (`true` activa, `false` pausada). |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación del registro. |
| `actualizadoEn`| `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de última actualización. |

* **Restricción UNIQUE 1:** `(negocioId, productoId)` (Garantiza máximo un descuento activo por producto en el negocio).
* **Restricción UNIQUE 2:** `(negocioId, servicioId)` (Garantiza máximo un descuento activo por servicio en el negocio).
* **Índice 1:** `(negocioId, tipo)` (Optimiza consultas de promociones filtradas por tipo de ítem).
* **Índice 2:** `(productoId)` (Optimiza verificación de precio con descuento en ventas de mostrador).
* **Índice 3:** `(servicioId)` (Optimiza cálculo de tarifa con descuento en agendamiento de turnos).

---

### 3.19 `tarjetas_fidelizacion` (Modelo: `TarjetaFidelizacion`)
Ciclos de la tarjeta de fidelización de un cliente en una barbería (HE-11). Un ciclo `ACTIVA` acumula insignias; al alcanzar la meta se marca `COMPLETADA` y se abre el ciclo siguiente. Aislamiento multitenant por `negocioId`.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único de la tarjeta (ciclo). |
| `negocioId` | `INT` | No | **FK** | — | Negocio dueño de la tarjeta (`ON DELETE RESTRICT`). |
| `clienteId` | `INT` | No | **FK** | — | Cliente titular, referenciado por `(negocioId, id)`. |
| `ciclo` | `INT` | No | — | `1` | Número de ciclo (1 = primera tarjeta). |
| `insignias` | `INT` | No | — | `0` | Insignias acumuladas en el ciclo (0..meta). |
| `estado` | `ENUM` | No | — | `ACTIVA` | `ACTIVA` o `COMPLETADA`. |
| `creadaEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `actualizadaEn` | `DATETIME(3)` | No | — | `AUTO UPDATE` | Fecha de última actualización. |
| `completadaEn` | `DATETIME(3)` | Sí | — | `NULL` | Instante en que se cerró el ciclo. |

* **Restricción UNIQUE 1:** `(negocioId, clienteId, ciclo)` (una sola tarjeta por cliente y ciclo).
* **Restricción UNIQUE 2:** `(negocioId, id)` (destino de las claves foráneas compuestas).
* **Índice 1:** `(negocioId, clienteId, estado)` (localiza el ciclo activo o los completados del cliente).

---

### 3.20 `insignias` (Modelo: `Insignia`)
Insignia otorgada por una reserva en estado `COMPLETED` (HE-11-HU-02). Aislamiento multitenant por `negocioId`.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único de la insignia. |
| `negocioId` | `INT` | No | **FK** | — | Negocio dueño de la insignia (`ON DELETE RESTRICT`). |
| `tarjetaId` | `INT` | No | **FK** | — | Tarjeta que acumula la insignia, vía `(negocioId, id)`. |
| `clienteId` | `INT` | No | **FK** | — | Cliente beneficiario, vía `(negocioId, id)`. |
| `reservaId` | `INT` | No | **FK / UK** | — | Reserva que la origina, vía `(negocioId, id)`. |
| `otorgadaEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Instante de acreditación. |

* **Restricción UNIQUE 1:** `(negocioId, reservaId)` (una reserva otorga como máximo una insignia; es el candado de idempotencia).
* **Índice 1:** `(negocioId, tarjetaId)` (detalle de una tarjeta).
* **Índice 2:** `(negocioId, clienteId)` (historial del cliente).

---

### 3.21 `recompensas` (Modelo: `Recompensa`)
Recompensa emitida al alcanzar un hito o completar una tarjeta (HE-11). Soporta premios posicionales por sello (`posicion`) y canje transaccional (`PATCH /fidelizacion/recompensas/:recompensaId/canjear`). Aislamiento multitenant por `negocioId`.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único de la recompensa. |
| `negocioId` | `INT` | No | **FK** | — | Negocio que la emite (`ON DELETE RESTRICT`). |
| `tarjetaId` | `INT` | No | **FK / UK** | — | Tarjeta que la genera, vía `(negocioId, id)`. |
| `clienteId` | `INT` | No | **FK** | — | Cliente beneficiario, vía `(negocioId, id)`. |
| `ciclo` | `INT` | No | — | — | Ciclo de tarjeta que la origina. |
| `posicion` | `INT` | No | **UK** | `10` | Posición de sello (1..meta) que desbloqueó la recompensa. |
| `descripcion` | `VARCHAR(255)` | No | — | — | Texto del beneficio (`fidelizacion_hitos` o `fidelizacion_recompensa_descripcion`). |
| `estado` | `ENUM` | No | — | `DISPONIBLE` | `DISPONIBLE` o `CANJEADA`. |
| `emitidaEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de emisión. |
| `canjeadaEn` | `DATETIME(3)` | Sí | — | `NULL` | Fecha de canje por el staff. |

* **Restricción UNIQUE 1:** `(negocioId, tarjetaId, posicion)` (una recompensa por hito posicional dentro de cada tarjeta).
* **Índice 1:** `(negocioId, clienteId, estado)` (recompensas disponibles del cliente).

---

### 3.22 `pagos_comisiones` (Modelo: `PagoComision`)
Pago de la comisión de una reserva ya completada (HE-09-HU-07). Una reserva se paga como
máximo una vez. Aislamiento multitenant por `negocioId`; las tres claves foráneas son
compuestas para impedir cruces entre negocios.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único del pago. |
| `negocioId` | `INT` | No | **FK / UK** | — | Negocio dueño del pago (`ON DELETE RESTRICT`). |
| `reservaId` | `INT` | No | **FK / UK** | — | Reserva pagada, vía `(negocioId, id)`. |
| `barberoId` | `INT` | No | **FK** | — | Barbero beneficiario, vía `(negocioId, id)`. |
| `monto` | `DECIMAL(10,2)` | No | — | — | Comisión pagada en COP, calculada al registrar. |
| `pagadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Instante del registro del pago. |

* **Restricción UNIQUE 1:** `(negocioId, reservaId)` (candado de idempotencia: impide pagar dos veces la misma comisión).
* **Índice 1:** `(negocioId, barberoId, pagadoEn)` (liquidaciones por barbero y periodo).

---

### 3.23 `calificaciones_servicio` (Modelo: `CalificacionServicio`)
Valoración inmutable registrada por el cliente tras completarse su reserva (`Reservation.status = COMPLETED`). Aislamiento multitenant por `negocioId` mediante claves foráneas compuestas `(negocioId, id)` hacia reserva, cliente, barbero y servicio.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único de la calificación. |
| `negocioId` | `INT` | No | **FK / UK** | — | Negocio dueño de la calificación (`ON DELETE RESTRICT`). |
| `reservaId` | `INT` | No | **FK / UK** | — | Reserva calificada, vía `(negocioId, id)`. |
| `clienteId` | `INT` | No | **FK** | — | Cliente autor, vía `(negocioId, id)`. |
| `barberoId` | `INT` | No | **FK** | — | Profesional evaluado, vía `(negocioId, id)`. |
| `servicioId` | `INT` | No | **FK** | — | Servicio prestado, vía `(negocioId, id)`. |
| `estrellas` | `TINYINT` | No | — | — | Puntuación entera entre `1` y `5` (con restricción `CHECK`). |
| `comentario` | `VARCHAR(500)` | Sí | — | `NULL` | Comentario opcional del cliente. |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha y hora de registro generada por el servidor. |

* **Restricción UNIQUE 1:** `(negocioId, reservaId)` (garantiza una sola valoración por reserva incluso bajo concurrencia).
* **Restricción CHECK:** `estrellas BETWEEN 1 AND 5`.
* **Índices:** `(negocioId, barberoId, creadoEn)`, `(negocioId, servicioId, creadoEn)`, `(negocioId, estrellas)`, `(negocioId, creadoEn)`.

---

### 3.24 `tokens_calificacion` (Modelo: `TokenCalificacion`)
Invitación de un solo uso enviada al cliente al completarse la reserva. Solo almacena el hash SHA-256 del token.

| Columna | Tipo SQL | Nulo | Clave | Valor por Defecto | Descripción |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `id` | `INT` | No | **PK** | `AUTO_INCREMENT` | Identificador único del token. |
| `negocioId` | `INT` | No | **FK / UK2** | — | Negocio dueño de la invitación (`ON DELETE RESTRICT`). |
| `reservaId` | `INT` | No | **FK / UK2** | — | Reserva invitada, vía `(negocioId, id)`. |
| `tokenHash` | `VARCHAR(64)` | No | **UK1** | — | Hash SHA-256 hexadecimal del token enviado por correo. |
| `expiraEn` | `DATETIME(3)` | No | — | — | Instante de expiración configurado (`CALIFICACIONES_TOKEN_EXPIRACION_HORAS`). |
| `usadoEn` | `DATETIME(3)` | Sí | — | `NULL` | Instante en que se consumió al registrar la calificación. |
| `enviadaEn` | `DATETIME(3)` | Sí | — | `NULL` | Instante de envío exitoso del correo (evita duplicados). |
| `creadoEn` | `DATETIME(3)` | No | — | `CURRENT_TIMESTAMP` | Fecha de creación. |
| `actualizadoEn` | `DATETIME(3)` | No | — | `AUTO UPDATE` | Última actualización. |

* **Restricción UNIQUE 1:** `tokenHash`.
* **Restricción UNIQUE 2:** `(negocioId, reservaId)` (una única invitación por reserva).
* **Índice 1:** `(negocioId, expiraEn)`.

---

## 4. 🛡️ Políticas de Integridad Referencial y Cascada

* **`ON DELETE RESTRICT` (Protección de Integridad de Datos):**  
  Las relaciones estructurales críticas (`Negocio -> Administrador`, `Negocio -> Barbero`, `Negocio -> Servicio`, `Negocio -> Producto`, `Reservation -> Barbero`) tienen eliminación restringida. No se puede borrar accidentalmente un negocio con historial financiero o citas programadas; se exige la desactivación lógica mediante `estado = INACTIVO`.
* **`ON DELETE CASCADE` (Limpieza de Dependencias Débiles):**  
  Tablas subordinadas exclusivas (`PerfilNegocio`, `RedSocialNegocio`, `BarberoServicio`, `BarberWeeklySlot`, `BarberScheduleBlock`) se eliminan automáticamente si la entidad padre es retirada.
* **`ON DELETE SET NULL` (Preservación de Trazabilidad):**  
  Si una cuenta global `Usuario` es dada de baja, el registro histórico en `Cliente.usuarioId` se establece en `NULL`, preservando intacto el historial de reservas de la barbería.

