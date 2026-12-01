-- ===========================================================================
-- HE-11: FIDELIZACION (tarjeta por cliente y barberia)
-- ===========================================================================
--
-- Migracion ADITIVA e idempotente. Crea tablas de fidelizacion y agrega FKs
-- compuestas solo cuando los indices destino existen (compatibilidad con
-- historiales donde el endurecimiento multitenant aun no se ha aplicado).
-- No modifica ni borra datos existentes.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS `tarjetas_fidelizacion` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `negocioId` INTEGER NOT NULL,
    `clienteId` INTEGER NOT NULL,
    `ciclo` INTEGER NOT NULL DEFAULT 1,
    `insignias` INTEGER NOT NULL DEFAULT 0,
    `estado` ENUM('ACTIVA', 'COMPLETADA') NOT NULL DEFAULT 'ACTIVA',
    `creadaEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizadaEn` DATETIME(3) NOT NULL,
    `completadaEn` DATETIME(3) NULL,
    UNIQUE INDEX `tarjetas_fidelizacion_negocioId_clienteId_ciclo_key`(`negocioId`, `clienteId`, `ciclo`),
    UNIQUE INDEX `tarjetas_fidelizacion_negocioId_id_key`(`negocioId`, `id`),
    INDEX `tarjetas_fidelizacion_negocioId_clienteId_estado_idx`(`negocioId`, `clienteId`, `estado`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `insignias` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `negocioId` INTEGER NOT NULL,
    `tarjetaId` INTEGER NOT NULL,
    `clienteId` INTEGER NOT NULL,
    `reservaId` INTEGER NOT NULL,
    `otorgadaEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `insignias_negocioId_reservaId_key`(`negocioId`, `reservaId`),
    INDEX `insignias_negocioId_tarjetaId_idx`(`negocioId`, `tarjetaId`),
    INDEX `insignias_negocioId_clienteId_idx`(`negocioId`, `clienteId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `recompensas` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `negocioId` INTEGER NOT NULL,
    `tarjetaId` INTEGER NOT NULL,
    `clienteId` INTEGER NOT NULL,
    `ciclo` INTEGER NOT NULL,
    `descripcion` VARCHAR(255) NOT NULL,
    `estado` ENUM('DISPONIBLE', 'CANJEADA') NOT NULL DEFAULT 'DISPONIBLE',
    `emitidaEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `canjeadaEn` DATETIME(3) NULL,
    UNIQUE INDEX `recompensas_negocioId_tarjetaId_key`(`negocioId`, `tarjetaId`),
    INDEX `recompensas_negocioId_clienteId_estado_idx`(`negocioId`, `clienteId`, `estado`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Indices destino para FKs compuestas (idempotentes; necesarios en pre-endurecimiento).
SET @reservations_negocio_id_key = (
    SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'reservations_negocioId_id_key'
);
SET @sql = IF(@reservations_negocio_id_key = 0,
    'CREATE UNIQUE INDEX `reservations_negocioId_id_key` ON `reservations`(`negocioId`, `id`)',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @cliente_negocio_id_key = (
    SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND INDEX_NAME = 'Cliente_negocioId_id_key'
);
SET @sql = IF(@cliente_negocio_id_key = 0,
    'CREATE UNIQUE INDEX `Cliente_negocioId_id_key` ON `Cliente`(`negocioId`, `id`)',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Helper pattern: add FK only when FK missing and referenced unique index exists.
-- tarjetas_fidelizacion.negocioId -> negocios.id
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'tarjetas_fidelizacion' AND CONSTRAINT_NAME = 'tarjetas_fidelizacion_negocioId_fkey');
SET @sql = IF(@fk = 0,
    'ALTER TABLE `tarjetas_fidelizacion` ADD CONSTRAINT `tarjetas_fidelizacion_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- tarjetas_fidelizacion.(negocioId,clienteId) -> Cliente.(negocioId,id)
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'tarjetas_fidelizacion' AND CONSTRAINT_NAME = 'tarjetas_fidelizacion_negocioId_clienteId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND INDEX_NAME = 'Cliente_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0,
    'ALTER TABLE `tarjetas_fidelizacion` ADD CONSTRAINT `tarjetas_fidelizacion_negocioId_clienteId_fkey` FOREIGN KEY (`negocioId`, `clienteId`) REFERENCES `Cliente`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- insignias.negocioId -> negocios.id
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'insignias' AND CONSTRAINT_NAME = 'insignias_negocioId_fkey');
SET @sql = IF(@fk = 0,
    'ALTER TABLE `insignias` ADD CONSTRAINT `insignias_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- insignias.(negocioId,tarjetaId) -> tarjetas_fidelizacion.(negocioId,id)
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'insignias' AND CONSTRAINT_NAME = 'insignias_negocioId_tarjetaId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tarjetas_fidelizacion' AND INDEX_NAME = 'tarjetas_fidelizacion_negocioId_id_key');
SET @sql = IF(@fk = 0 AND @idx > 0,
    'ALTER TABLE `insignias` ADD CONSTRAINT `insignias_negocioId_tarjetaId_fkey` FOREIGN KEY (`negocioId`, `tarjetaId`) REFERENCES `tarjetas_fidelizacion`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- insignias.(negocioId,clienteId) -> Cliente.(negocioId,id)
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'insignias' AND CONSTRAINT_NAME = 'insignias_negocioId_clienteId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND INDEX_NAME = 'Cliente_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0,
    'ALTER TABLE `insignias` ADD CONSTRAINT `insignias_negocioId_clienteId_fkey` FOREIGN KEY (`negocioId`, `clienteId`) REFERENCES `Cliente`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- insignias.(negocioId,reservaId) -> reservations.(negocioId,id)
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'insignias' AND CONSTRAINT_NAME = 'insignias_negocioId_reservaId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'reservations_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0,
    'ALTER TABLE `insignias` ADD CONSTRAINT `insignias_negocioId_reservaId_fkey` FOREIGN KEY (`negocioId`, `reservaId`) REFERENCES `reservations`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- recompensas.negocioId -> negocios.id
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'recompensas' AND CONSTRAINT_NAME = 'recompensas_negocioId_fkey');
SET @sql = IF(@fk = 0,
    'ALTER TABLE `recompensas` ADD CONSTRAINT `recompensas_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- recompensas.(negocioId,tarjetaId) -> tarjetas_fidelizacion.(negocioId,id)
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'recompensas' AND CONSTRAINT_NAME = 'recompensas_negocioId_tarjetaId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tarjetas_fidelizacion' AND INDEX_NAME = 'tarjetas_fidelizacion_negocioId_id_key');
SET @sql = IF(@fk = 0 AND @idx > 0,
    'ALTER TABLE `recompensas` ADD CONSTRAINT `recompensas_negocioId_tarjetaId_fkey` FOREIGN KEY (`negocioId`, `tarjetaId`) REFERENCES `tarjetas_fidelizacion`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- recompensas.(negocioId,clienteId) -> Cliente.(negocioId,id)
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'recompensas' AND CONSTRAINT_NAME = 'recompensas_negocioId_clienteId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND INDEX_NAME = 'Cliente_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Cliente' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0,
    'ALTER TABLE `recompensas` ADD CONSTRAINT `recompensas_negocioId_clienteId_fkey` FOREIGN KEY (`negocioId`, `clienteId`) REFERENCES `Cliente`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
