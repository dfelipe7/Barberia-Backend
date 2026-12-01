-- ===========================================================================
-- HE-09: REPORTES FINANCIEROS (snapshot de comisión + pagos de comisiones)
-- ===========================================================================
--
-- Migracion ADITIVA: anade el porcentaje de comision vigente en el momento de
-- completar una reserva y crea `pagos_comisiones` para registrar cuando una
-- comision fue cancelada. No modifica ni borra datos existentes.
--
-- Las reservas COMPLETADAS anteriores quedan con snapshot NULL: los reportes
-- usan el porcentaje vigente del barbero como fallback (ver DEBT-010).
-- `reservations_negocioId_status_date_idx` apoya el filtro de los reportes.
--
-- ROLLBACK:
--   ALTER TABLE `reservations` DROP INDEX `reservations_negocioId_status_date_idx`;
--   ALTER TABLE `reservations` DROP COLUMN `porcentajeComisionReserva`;
--   DROP TABLE `pagos_comisiones`;
-- ===========================================================================

-- AlterTable
ALTER TABLE `reservations`
    ADD COLUMN `porcentajeComisionReserva` DECIMAL(5, 2) NULL,
    ADD INDEX `reservations_negocioId_status_date_idx`(`negocioId`, `status`, `date`);

-- CreateTable
CREATE TABLE `pagos_comisiones` (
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

-- AddForeignKey
ALTER TABLE `pagos_comisiones` ADD CONSTRAINT `pagos_comisiones_negocioId_fkey` FOREIGN KEY (`negocioId`) REFERENCES `negocios`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pagos_comisiones` ADD CONSTRAINT `pagos_comisiones_negocioId_reservaId_fkey` FOREIGN KEY (`negocioId`, `reservaId`) REFERENCES `reservations`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pagos_comisiones` ADD CONSTRAINT `pagos_comisiones_negocioId_barberoId_fkey` FOREIGN KEY (`negocioId`, `barberoId`) REFERENCES `Barbero`(`negocioId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;
