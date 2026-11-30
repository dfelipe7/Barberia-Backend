import { Module } from '@nestjs/common';
import { ClientesAuthModule } from '../../auth/clientes/clientes-auth.module';
import { FidelizacionController } from './controller/fidelizacion.controller';
import { FidelizacionInfraModule } from './fidelizacion-infra.module';

/** Módulo HTTP de fidelización (HE-11-HU-03/HU-04). */
@Module({
  imports: [FidelizacionInfraModule, ClientesAuthModule],
  controllers: [FidelizacionController],
})
export class FidelizacionModule {}
