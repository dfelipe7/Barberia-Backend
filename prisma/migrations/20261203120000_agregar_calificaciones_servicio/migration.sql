-- ===========================================================================
-- Calificación del servicio (post-servicio)
-- ===========================================================================
-- Migración ADITIVA e idempotente. No modifica ni elimina datos existentes.
-- Compatible con historiales pre-endurecimiento: agrega FKs compuestas solo
-- cuando los índices destino existen y la columna `negocioId` referenciada es
-- `NOT NULL`.
--
-- Crea:
--   1. `calificaciones_servicio`: una valoración por reserva COMPLETED.
--   2. `tokens_calificacion`: invitación de un solo uso por reserva, guardando
--      únicamente el HASH SHA-256 del token (nunca el token en claro).
--
-- Garantías a nivel de base de datos:
--   - UNIQUE (negocioId, reservaId) en ambas tablas: ni dobles valoraciones ni
--     invitaciones duplicadas, incluso con peticiones concurrentes.
--   - FKs compuestas (negocioId, id) hacia reservations, Cliente, Barbero y
--     Servicio: impiden cruzar entidades de dos barberías.
--   - CHECK de estrellas entre 1 y 5.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS `calificaciones_servicio` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `negocioId` INTEGER NOT NULL,
    `reservaId` INTEGER NOT NULL,
    `clienteId` INTEGER NOT NULL,
    `barberoId` INTEGER NOT NULL,
    `servicioId` INTEGER NOT NULL,
    `estrellas` TINYINT NOT NULL,
    `comentario` VARCHAR(500) NULL,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `calificaciones_servicio_negocioId_reservaId_key`(`negocioId`, `reservaId`),
    INDEX `calificaciones_servicio_negocioId_barberoId_creadoEn_idx`(`negocioId`, `barberoId`, `creadoEn`),
    INDEX `calificaciones_servicio_negocioId_servicioId_creadoEn_idx`(`negocioId`, `servicioId`, `creadoEn`),
    INDEX `calificaciones_servicio_negocioId_estrellas_idx`(`negocioId`, `estrellas`),
    INDEX `calificaciones_servicio_negocioId_creadoEn_idx`(`negocioId`, `creadoEn`),
    PRIMARY KEY (`id`),
    CONSTRAINT `calificaciones_servicio_estrellas_check` CHECK (`estrellas` BETWEEN 1 AND 5)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tokens_calificacion` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `negocioId` INTEGER NOT NULL,
    `reservaId` INTEGER NOT NULL,
    `tokenHash` VARCHAR(64) NOT NULL,
    `expiraEn` DATETIME(3) NOT NULL,
    `usadoEn` DATETIME(3) NULL,
    `enviadaEn` DATETIME(3) NULL,
    `creadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizadoEn` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tokens_calificacion_tokenHash_key`(`tokenHash`),
    UNIQUE INDEX `tokens_calificacion_negocioId_reservaId_key`(`negocioId`, `reservaId`),
    INDEX `tokens_calificacion_negocioId_expiraEn_idx`(`negocioId`, `expiraEn`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Destinos de claves foráneas compuestas (idempotente: pueden existir ya).
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'reservations_negocioId_id_key');
SET @sql = IF(@idx = 0, 'CREATE UNIQUE INDEX `reservations_negocioId_id_key` ON `reservations`(`negocioId`, `id`)', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND INDEX_NAME = 'Cliente_negocioId_id_key');
SET @sql = IF(@idx = 0, 'CREATE UNIQUE INDEX `Cliente_negocioId_id_key` ON `Cliente`(`negocioId`, `id`)', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Barbero' AND INDEX_NAME = 'Barbero_negocioId_id_key');
SET @sql = IF(@idx = 0, 'CREATE UNIQUE INDEX `Barbero_negocioId_id_key` ON `Barbero`(`negocioId`, `id`)', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Servicio' AND INDEX_NAME = 'Servicio_negocioId_id_key');
SET @sql = IF(@idx = 0, 'CREATE UNIQUE INDEX `Servicio_negocioId_id_key` ON `Servicio`(`negocioId`, `id`)', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FK hacia el negocio (tenant).
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'calificaciones_servicio' AND CONSTRAINT_NAME = 'calificaciones_servicio_negocioId_fkey');
SET @sql = IF(@fk = 0, 'ALTER TABLE `calificaciones_servicio` ADD CONSTRAINT `calificaciones_servicio_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FK compuesta hacia la reserva: solo si el índice destino existe y negocioId es NOT NULL.
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'calificaciones_servicio' AND CONSTRAINT_NAME = 'calificaciones_servicio_negocioId_reservaId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'reservations_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0, 'ALTER TABLE `calificaciones_servicio` ADD CONSTRAINT `calificaciones_servicio_negocioId_reservaId_fkey` FOREIGN KEY (`negocioId`, `reservaId`) REFERENCES `reservations`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FK compuesta hacia el cliente.
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'calificaciones_servicio' AND CONSTRAINT_NAME = 'calificaciones_servicio_negocioId_clienteId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND INDEX_NAME = 'Cliente_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0, 'ALTER TABLE `calificaciones_servicio` ADD CONSTRAINT `calificaciones_servicio_negocioId_clienteId_fkey` FOREIGN KEY (`negocioId`, `clienteId`) REFERENCES `Cliente`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FK compuesta hacia el barbero.
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'calificaciones_servicio' AND CONSTRAINT_NAME = 'calificaciones_servicio_negocioId_barberoId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Barbero' AND INDEX_NAME = 'Barbero_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Barbero' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0, 'ALTER TABLE `calificaciones_servicio` ADD CONSTRAINT `calificaciones_servicio_negocioId_barberoId_fkey` FOREIGN KEY (`negocioId`, `barberoId`) REFERENCES `Barbero`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FK compuesta hacia el servicio.
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'calificaciones_servicio' AND CONSTRAINT_NAME = 'calificaciones_servicio_negocioId_servicioId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Servicio' AND INDEX_NAME = 'Servicio_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Servicio' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0, 'ALTER TABLE `calificaciones_servicio` ADD CONSTRAINT `calificaciones_servicio_negocioId_servicioId_fkey` FOREIGN KEY (`negocioId`, `servicioId`) REFERENCES `Servicio`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FK de la invitación hacia el negocio.
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'tokens_calificacion' AND CONSTRAINT_NAME = 'tokens_calificacion_negocioId_fkey');
SET @sql = IF(@fk = 0, 'ALTER TABLE `tokens_calificacion` ADD CONSTRAINT `tokens_calificacion_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FK compuesta de la invitación hacia la reserva.
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'tokens_calificacion' AND CONSTRAINT_NAME = 'tokens_calificacion_negocioId_reservaId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'reservations_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0, 'ALTER TABLE `tokens_calificacion` ADD CONSTRAINT `tokens_calificacion_negocioId_reservaId_fkey` FOREIGN KEY (`negocioId`, `reservaId`) REFERENCES `reservations`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
