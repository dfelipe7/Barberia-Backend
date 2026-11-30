-- ===========================================================================
-- HE-11: FIDELIZACION (tarjeta por cliente y barberia)
-- ===========================================================================
--
-- Migracion ADITIVA: crea `tarjetas_fidelizacion`, `insignias` y `recompensas`,
-- y anade el indice unico `(negocioId, id)` a `reservations` para que
-- `insignias` pueda referenciar la reserva con clave foranea compuesta.
-- No modifica ni borra datos existentes y no requiere backfill.
--
-- REGLAS:
--   - Un ciclo por `(negocioId, clienteId, ciclo)`: la creacion de tarjeta es
--     idempotente. El ciclo activo es el de mayor `ciclo` con estado ACTIVA.
--   - `(negocioId, reservaId)` es UNICO en `insignias`: una reserva otorga como
--     maximo una insignia, aunque la acreditacion se reintente.
--   - Una recompensa por tarjeta completada: `(negocioId, tarjetaId)` UNICO.
--   - Todas las claves foraneas son COMPUESTAS con `negocioId`: la base de
--     datos impide cruzar datos de dos barberias.
--
-- ROLLBACK:
--   ALTER TABLE `insignias` DROP FOREIGN KEY `insignias_negocioId_reservaId_fkey`;
--   ALTER TABLE `insignias` DROP FOREIGN KEY `insignias_negocioId_clienteId_fkey`;
--   ALTER TABLE `insignias` DROP FOREIGN KEY `insignias_negocioId_tarjetaId_fkey`;
--   ALTER TABLE `insignias` DROP FOREIGN KEY `insignias_negocioId_fkey`;
--   ALTER TABLE `recompensas` DROP FOREIGN KEY `recompensas_negocioId_clienteId_fkey`;
--   ALTER TABLE `recompensas` DROP FOREIGN KEY `recompensas_negocioId_tarjetaId_fkey`;
--   ALTER TABLE `recompensas` DROP FOREIGN KEY `recompensas_negocioId_fkey`;
--   ALTER TABLE `tarjetas_fidelizacion` DROP FOREIGN KEY `tarjetas_fidelizacion_negocioId_clienteId_fkey`;
--   ALTER TABLE `tarjetas_fidelizacion` DROP FOREIGN KEY `tarjetas_fidelizacion_negocioId_fkey`;
--   DROP TABLE `insignias`;
--   DROP TABLE `recompensas`;
--   DROP TABLE `tarjetas_fidelizacion`;
--   DROP INDEX `reservations_negocioId_id_key` ON `reservations`;
-- ===========================================================================

-- CreateTable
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

-- CreateTable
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

-- CreateTable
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

-- CreateIndex (destino de la clave foranea compuesta de `insignias`)
SET @reservations_negocio_id_key = (
    SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'reservations'
       AND INDEX_NAME = 'reservations_negocioId_id_key'
);
SET @reservations_negocio_id_key_sql = IF(@reservations_negocio_id_key = 0,
    'CREATE UNIQUE INDEX `reservations_negocioId_id_key` ON `reservations`(`negocioId`, `id`)',
    'DO 0');
PREPARE reservations_negocio_id_key_stmt FROM @reservations_negocio_id_key_sql;
EXECUTE reservations_negocio_id_key_stmt;
DEALLOCATE PREPARE reservations_negocio_id_key_stmt;

-- AddForeignKey
SET @tarjetas_negocio_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'tarjetas_fidelizacion'
       AND CONSTRAINT_NAME = 'tarjetas_fidelizacion_negocioId_fkey'
);
SET @tarjetas_negocio_fk_sql = IF(@tarjetas_negocio_fk = 0,
    'ALTER TABLE `tarjetas_fidelizacion` ADD CONSTRAINT `tarjetas_fidelizacion_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE tarjetas_negocio_fk_stmt FROM @tarjetas_negocio_fk_sql;
EXECUTE tarjetas_negocio_fk_stmt;
DEALLOCATE PREPARE tarjetas_negocio_fk_stmt;

-- AddForeignKey
SET @tarjetas_cliente_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'tarjetas_fidelizacion'
       AND CONSTRAINT_NAME = 'tarjetas_fidelizacion_negocioId_clienteId_fkey'
);
SET @tarjetas_cliente_fk_sql = IF(@tarjetas_cliente_fk = 0,
    'ALTER TABLE `tarjetas_fidelizacion` ADD CONSTRAINT `tarjetas_fidelizacion_negocioId_clienteId_fkey` FOREIGN KEY (`negocioId`, `clienteId`) REFERENCES `Cliente`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE tarjetas_cliente_fk_stmt FROM @tarjetas_cliente_fk_sql;
EXECUTE tarjetas_cliente_fk_stmt;
DEALLOCATE PREPARE tarjetas_cliente_fk_stmt;

-- AddForeignKey
SET @insignias_negocio_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'insignias'
       AND CONSTRAINT_NAME = 'insignias_negocioId_fkey'
);
SET @insignias_negocio_fk_sql = IF(@insignias_negocio_fk = 0,
    'ALTER TABLE `insignias` ADD CONSTRAINT `insignias_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE insignias_negocio_fk_stmt FROM @insignias_negocio_fk_sql;
EXECUTE insignias_negocio_fk_stmt;
DEALLOCATE PREPARE insignias_negocio_fk_stmt;

-- AddForeignKey
SET @insignias_tarjeta_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'insignias'
       AND CONSTRAINT_NAME = 'insignias_negocioId_tarjetaId_fkey'
);
SET @insignias_tarjeta_fk_sql = IF(@insignias_tarjeta_fk = 0,
    'ALTER TABLE `insignias` ADD CONSTRAINT `insignias_negocioId_tarjetaId_fkey` FOREIGN KEY (`negocioId`, `tarjetaId`) REFERENCES `tarjetas_fidelizacion`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE insignias_tarjeta_fk_stmt FROM @insignias_tarjeta_fk_sql;
EXECUTE insignias_tarjeta_fk_stmt;
DEALLOCATE PREPARE insignias_tarjeta_fk_stmt;

-- AddForeignKey
SET @insignias_cliente_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'insignias'
       AND CONSTRAINT_NAME = 'insignias_negocioId_clienteId_fkey'
);
SET @insignias_cliente_fk_sql = IF(@insignias_cliente_fk = 0,
    'ALTER TABLE `insignias` ADD CONSTRAINT `insignias_negocioId_clienteId_fkey` FOREIGN KEY (`negocioId`, `clienteId`) REFERENCES `Cliente`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE insignias_cliente_fk_stmt FROM @insignias_cliente_fk_sql;
EXECUTE insignias_cliente_fk_stmt;
DEALLOCATE PREPARE insignias_cliente_fk_stmt;

-- AddForeignKey
SET @insignias_reserva_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'insignias'
       AND CONSTRAINT_NAME = 'insignias_negocioId_reservaId_fkey'
);
SET @insignias_reserva_fk_sql = IF(@insignias_reserva_fk = 0,
    'ALTER TABLE `insignias` ADD CONSTRAINT `insignias_negocioId_reservaId_fkey` FOREIGN KEY (`negocioId`, `reservaId`) REFERENCES `reservations`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE insignias_reserva_fk_stmt FROM @insignias_reserva_fk_sql;
EXECUTE insignias_reserva_fk_stmt;
DEALLOCATE PREPARE insignias_reserva_fk_stmt;

-- AddForeignKey
SET @recompensas_negocio_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'recompensas'
       AND CONSTRAINT_NAME = 'recompensas_negocioId_fkey'
);
SET @recompensas_negocio_fk_sql = IF(@recompensas_negocio_fk = 0,
    'ALTER TABLE `recompensas` ADD CONSTRAINT `recompensas_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE recompensas_negocio_fk_stmt FROM @recompensas_negocio_fk_sql;
EXECUTE recompensas_negocio_fk_stmt;
DEALLOCATE PREPARE recompensas_negocio_fk_stmt;

-- AddForeignKey
SET @recompensas_tarjeta_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'recompensas'
       AND CONSTRAINT_NAME = 'recompensas_negocioId_tarjetaId_fkey'
);
SET @recompensas_tarjeta_fk_sql = IF(@recompensas_tarjeta_fk = 0,
    'ALTER TABLE `recompensas` ADD CONSTRAINT `recompensas_negocioId_tarjetaId_fkey` FOREIGN KEY (`negocioId`, `tarjetaId`) REFERENCES `tarjetas_fidelizacion`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE recompensas_tarjeta_fk_stmt FROM @recompensas_tarjeta_fk_sql;
EXECUTE recompensas_tarjeta_fk_stmt;
DEALLOCATE PREPARE recompensas_tarjeta_fk_stmt;

-- AddForeignKey
SET @recompensas_cliente_fk = (
    SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'recompensas'
       AND CONSTRAINT_NAME = 'recompensas_negocioId_clienteId_fkey'
);
SET @recompensas_cliente_fk_sql = IF(@recompensas_cliente_fk = 0,
    'ALTER TABLE `recompensas` ADD CONSTRAINT `recompensas_negocioId_clienteId_fkey` FOREIGN KEY (`negocioId`, `clienteId`) REFERENCES `Cliente`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE',
    'DO 0');
PREPARE recompensas_cliente_fk_stmt FROM @recompensas_cliente_fk_sql;
EXECUTE recompensas_cliente_fk_stmt;
DEALLOCATE PREPARE recompensas_cliente_fk_stmt;
