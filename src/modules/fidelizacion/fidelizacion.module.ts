import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { ClientesAuthModule } from '../../auth/clientes/clientes-auth.module';
import { FidelizacionController } from './controller/fidelizacion.controller';
import { FidelizacionInfraModule } from './fidelizacion-infra.module';

/** Módulo HTTP de fidelización (HE-11-HU-03/HU-04/HU-05). */
@Module({
  imports: [FidelizacionInfraModule, ClientesAuthModule, AuthModule],
  controllers: [FidelizacionController],
})
export class FidelizacionModule {}
