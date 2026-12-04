# 06. Vista de Tiempo de Ejecución (Arc42 §6)

La vista de ejecución describe el comportamiento dinámico y las interacciones temporales entre componentes durante escenarios clave.

---

## 6.1 Escenario 1: Creación Atómica de Cita y Notificación Asíncrona por WhatsApp

Describe el ciclo de vida completo desde que un cliente solicita un turno hasta que se confirma y notifica:

```mermaid
sequenceDiagram
    autonumber
    actor C as Cliente (Web/Móvil)
    participant Front as Frontend (Axios)
    participant Interceptor as NegocioContextInterceptor
    participant RC as ReservasController
    participant RS as ReservasService
    participant RR as ReservasRepository
    participant DB as MySQL 8.0 (Prisma)
    participant WS as WhatsAppService (Baileys)

    C->>Front: Selecciona servicio, barbero, fecha y hora
    Front->>Interceptor: POST /reservas (Header: X-Negocio-Slug: sede-centro)
    Interceptor->>Interceptor: Resuelve slug y asigna request.negocioId = 4
    Interceptor->>RC: Petición contextualizada + DTO validado
    RC->>RS: crearReserva(dto, negocioId=4)
    RS->>RR: crearConBloqueo(...)
    
    rect rgb(240, 248, 255)
        Note over RR,DB: Transacción Atómica de Disponibilidad
        RR->>DB: SELECT horario, bloqueos y citas existentes (FOR UPDATE)
        alt Franja ocupada o no disponible
            DB-->>RR: Conflicto detectado
            RR-->>RS: Error 409 Conflict
            RS-->>Front: Error de concurrencia al usuario
        else Franja libre
            RR->>DB: INSERT INTO reservas (negocioId=4, ...)
            DB-->>RR: Reserva confirmada con ID y tokenGestion
        end
    end

    RR-->>RS: Objeto Reserva creado
    RS-->>RC: Respuesta con Voucher y Enlace de Gestión
    RC-->>Front: HTTP 201 Created (Datos de reserva)
    Front-->>C: Renderiza Voucher digital en pantalla

    Note over RS,WS: Despacho Asíncrono Desacoplado (Segundo Plano)
    RS-)WS: dispararConfirmacionWhatsApp(reserva, negocioId=4)
    WS->>WS: Consulta sesión en memoria para negocioId=4
    alt Sesión online
        WS-)C: Envío de mensaje por WhatsApp al número del cliente
    else Sesión temporalmente offline
        WS->>WS: Encola en colasPendientes[4] para reintento automático
    end
```

---

## 6.2 Escenario 2: Autenticación con Google OAuth2 y Protección Anti-Takeover

Garantiza que una cuenta registrada localmente con un correo no sea suplantada por un inicio de sesión de Google con un `sub` distinto:

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant Front as Frontend
    participant AC as AuthController
    participant AS as AuthService
    participant G as Google Identity API
    participant DB as MySQL (Prisma)

    U->>Front: Clic en "Continuar con Google"
    Front->>G: Solicita credencial ID Token
    G-->>Front: Retorna Google JWT (contiene sub, email, name)
    Front->>AC: POST /auth/google { token }
    AC->>AS: validarTokenGoogle(token)
    AS->>G: Verifica firma criptográfica del token
    G-->>AS: Token verificado (email: "carlos@gmail.com", sub: "google-uid-123")
    
    AS->>DB: SELECT * FROM usuarios WHERE email = 'carlos@gmail.com'
    alt Usuario ya existía con otro googleId
        DB-->>AS: Usuario encontrado (googleId != 'google-uid-123')
        AS-->>AC: Error 401 Unauthorized (Anti-Account Takeover)
        AC-->>Front: Bloqueo de inicio de sesión por discrepancia de identidad
    else Usuario nuevo o con googleId coincidente
        AS->>DB: UPSERT usuario con googleId verificado
        AS->>AS: Genera JWT de sesión del SaaS
        AS-->>AC: Retorna JWT y perfil del usuario
        AC-->>Front: HTTP 200 OK con sesión activa
    end
```

---

## 6.3 Escenario 3: Subida y Sanitización de Recursos de Marca

Muestra cómo se garantiza el aislamiento en disco y la seguridad ante archivos maliciosos:

```mermaid
sequenceDiagram
    autonumber
    actor A as Administrador
    participant Front as Frontend
    participant PC as PerfilNegocioController
    participant Multer as Multer Storage Engine
    participant Security as Seguridad Utils
    participant FS as Sistema de Archivos (/uploads)

    A->>Front: Selecciona imagen de logotipo (PNG / SVG)
    Front->>PC: POST /perfil-negocio/logo (Multipart/form-data, X-Negocio-Slug)
    PC->>Multer: Procesa stream del archivo
    Multer->>Multer: Resuelve ruta física: /uploads/negocios/{negocioId}/logos/
    Multer->>Security: Inspecciona primeros bytes del archivo (Magic Bytes)
    
    alt Extensión no coincide con el contenido real
        Security-->>PC: Rechaza archivo por discrepancia MIME
        PC-->>Front: HTTP 400 Bad Request
    else Archivo es SVG
        Security->>Security: Ejecuta sanitize-html eliminando <script> y onload
        Security->>FS: Escribe SVG sanitizado en disco
    else Archivo binario legítimo (PNG/JPG)
        Security->>FS: Escribe archivo en disco
    end

    PC-->>Front: HTTP 200 OK con URL pública del recurso
```


---

## 6.4 Escenario 4: Acreditaci?n de Insignia de Fidelizaci?n al Completar Reserva

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Admin/Barbero
    participant RC as ReservasController
    participant RS as ReservasService
    participant DB as MySQL (Prisma)
    participant FS as FidelizacionService

    Staff->>RC: PATCH /reservas/:id/estado { estado: COMPLETED }
    RC->>RS: actualizarEstado(...)
    RS->>DB: UPDATE reservas SET estado='COMPLETED', porcentajeComisionReserva=snapshot
    DB-->>RS: Reserva completada
    RS->>FS: acreditarInsignia(negocioId, clienteId)
    FS->>DB: UPSERT tarjeta/ciclo, incrementa insignias
    alt Meta alcanzada
        FS->>DB: Crea recompensa DISPONIBLE y nuevo ciclo
    else Meta no alcanzada
        FS->>DB: Conserva ciclo activo
    end
    RS-->>RC: Reserva actualizada
    RC-->>Staff: HTTP 200 OK
```

> [!NOTE]
> Las recompensas soportan hitos posicionales (`posicion` en tarjeta) y canje transaccional (`PATCH /fidelizacion/recompensas/:recompensaId/canjear`).

---

## 6.5 Escenario 5: Consulta de Reportes y Pago de Comisi?n

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Administrador
    participant RepC as ReportesController
    participant RG as JwtAuthGuard/RolesGuard
    participant RepS as ReportesService
    participant DB as MySQL (Prisma)

    Admin->>RepC: GET /reportes/comisiones?desde=&hasta=
    RepC->>RG: Valida JWT, rol y contexto negocio
    RG-->>RepC: Acceso permitido
    RepC->>RepS: obtenerComisiones(filtro)
    RepS->>DB: SELECT reservas COMPLETED + pagos_comision
    DB-->>RepS: Filas con precioReservado y snapshot comisi?n
    RepS-->>Admin: HTTP 200 {devengadas, pagadas, pendientes}

    Admin->>RepC: POST /reportes/comisiones/pagar {reservaId}
    RepC->>RepS: pagarComision(reservaId)
    RepS->>DB: Verifica reserva COMPLETED y PagoComision ?nico
    alt Ya pagada o no completada
        DB-->>RepS: Conflicto
        RepS-->>Admin: HTTP 409 Conflict
    else Pendiente
        RepS->>DB: INSERT pagos_comision
        RepS-->>Admin: HTTP 201 {estado: PAGADA}
    end
```

---

## 6.6 Escenario 6: Cierre de Cita, Calificación Consolidada (WhatsApp + Correo) y Vinculación de Invitado

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Barbero / Admin
    participant RS as ReservasService
    participant ICS as InvitacionCalificacionService
    participant Mail as MailerService
    participant WS as WhatsAppService
    actor C as Cliente

    Staff->>RS: PATCH /reservas/:id/estado (COMPLETED)
    RS->>ICS: invitarParaCompletado(reservaId)
    ICS->>ICS: Genera token único (SHA-256) y construye enlace /calificar
    alt Cliente tiene email
        ICS-)Mail: Envía invitación HTML por correo
    end
    ICS-->>RS: Retorna enlaceCalificacion
    RS-)WS: dispararCompletadoWhatsApp(reserva, enlaceCalificacion)
    WS-)C: Envía 1 solo mensaje WhatsApp con cierre + enlace /calificar

    Note over C,RS: Si reservó como invitado y luego crea cuenta
    C->>RS: POST /fidelizacion/reservas-invitado/vincular {reservaId, tokenGestion}
    RS->>C: Valida gestionTokenHash (timingSafeEqual), reasigna clienteId y acredita insignia si COMPLETED
```
