import { Module } from '@nestjs/common';
import { FidelizacionRepository } from './repository/fidelizacion.repository';
import { FidelizacionService } from './service/fidelizacion.service';

/**
 * Infraestructura de fidelización (HE-11).
 *
 * Separada del módulo HTTP para que el login de clientes y la transición a
 * COMPLETED de una reserva puedan usarla sin crear un ciclo de módulos:
 *
 *   ClientesAuthModule ──▶ FidelizacionInfraModule
 *   ReservasModule     ──▶ FidelizacionInfraModule
 *   FidelizacionModule ──▶ FidelizacionInfraModule + ClientesAuthModule
 *
 * No importa nada: `PrismaModule`, `ConfiguracionModule` y `NegociosModule` son
 * globales.
 */
@Module({
  providers: [FidelizacionRepository, FidelizacionService],
  exports: [FidelizacionService],
})
export class FidelizacionInfraModule {}
