-- ===========================================================================
-- HE-11: Premios configurables por posición en la tarjeta de fidelización
-- ===========================================================================
-- Migración idempotente: agrega `posicion` a `recompensas` y reemplaza el
-- índice único `(negocioId, tarjetaId)` por `(negocioId, tarjetaId, posicion)`
-- creando antes el índice no-único `(negocioId, tarjetaId)` requerido por la FK.
-- ===========================================================================

SET @col_pos = (
    SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recompensas' AND COLUMN_NAME = 'posicion'
);
SET @sql = IF(@col_pos = 0,
    'ALTER TABLE `recompensas` ADD COLUMN `posicion` INTEGER NOT NULL DEFAULT 10',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx_nt = (
    SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recompensas' AND INDEX_NAME = 'recompensas_negocioId_tarjetaId_idx'
);
SET @sql = IF(@idx_nt = 0,
    'CREATE INDEX `recompensas_negocioId_tarjetaId_idx` ON `recompensas`(`negocioId`, `tarjetaId`)',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @uk_old = (
    SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recompensas' AND INDEX_NAME = 'recompensas_negocioId_tarjetaId_key'
);
SET @sql = IF(@uk_old > 0,
    'DROP INDEX `recompensas_negocioId_tarjetaId_key` ON `recompensas`',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @uk_new = (
    SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recompensas' AND INDEX_NAME = 'recompensas_negocioId_tarjetaId_posicion_key'
);
SET @sql = IF(@uk_new = 0,
    'CREATE UNIQUE INDEX `recompensas_negocioId_tarjetaId_posicion_key` ON `recompensas`(`negocioId`, `tarjetaId`, `posicion`)',
    'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
