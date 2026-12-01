-- ===========================================================================
-- HE-09: REPORTES FINANCIEROS (snapshot de comision + pagos de comisiones)
-- ===========================================================================
-- Migracion ADITIVA e idempotente. Compatible con historiales pre-endurecimiento:
-- agrega FKs compuestas solo cuando los indices destino existen y negocioId es NOT NULL.
-- ===========================================================================

-- AlterTable (idempotente)
SET @col = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'porcentajeComisionReserva');
SET @sql = IF(@col = 0, 'ALTER TABLE `reservations` ADD COLUMN `porcentajeComisionReserva` DECIMAL(5, 2) NULL', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'reservations_negocioId_status_date_idx');
SET @sql = IF(@idx = 0, 'ALTER TABLE `reservations` ADD INDEX `reservations_negocioId_status_date_idx`(`negocioId`, `status`, `date`)', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS `pagos_comisiones` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `negocioId` INTEGER NOT NULL,
    `reservaId` INTEGER NOT NULL,
    `barberoId` INTEGER NOT NULL,
    `monto` DECIMAL(10, 2) NOT NULL,
    `pagadoEn` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `pagos_comisiones_negocioId_reservaId_key`(`negocioId`, `reservaId`),
    INDEX `pagos_comisiones_negocioId_barberoId_pagadoEn_idx`(`negocioId`, `barberoId`, `pagadoEn`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Indices destino para FKs compuestas (idempotentes).
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'reservations_negocioId_id_key');
SET @sql = IF(@idx = 0, 'CREATE UNIQUE INDEX `reservations_negocioId_id_key` ON `reservations`(`negocioId`, `id`)', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Barbero' AND INDEX_NAME = 'Barbero_negocioId_id_key');
SET @sql = IF(@idx = 0, 'CREATE UNIQUE INDEX `Barbero_negocioId_id_key` ON `Barbero`(`negocioId`, `id`)', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- FKs
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'pagos_comisiones' AND CONSTRAINT_NAME = 'pagos_comisiones_negocioId_fkey');
SET @sql = IF(@fk = 0, 'ALTER TABLE `pagos_comisiones` ADD CONSTRAINT `pagos_comisiones_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'pagos_comisiones' AND CONSTRAINT_NAME = 'pagos_comisiones_negocioId_reservaId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'reservations_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0, 'ALTER TABLE `pagos_comisiones` ADD CONSTRAINT `pagos_comisiones_negocioId_reservaId_fkey` FOREIGN KEY (`negocioId`, `reservaId`) REFERENCES `reservations`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'pagos_comisiones' AND CONSTRAINT_NAME = 'pagos_comisiones_negocioId_barberoId_fkey');
SET @idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Barbero' AND INDEX_NAME = 'Barbero_negocioId_id_key');
SET @nn = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Barbero' AND COLUMN_NAME = 'negocioId' AND IS_NULLABLE = 'NO');
SET @sql = IF(@fk = 0 AND @idx > 0 AND @nn > 0, 'ALTER TABLE `pagos_comisiones` ADD CONSTRAINT `pagos_comisiones_negocioId_barberoId_fkey` FOREIGN KEY (`negocioId`, `barberoId`) REFERENCES `Barbero`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE', 'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
