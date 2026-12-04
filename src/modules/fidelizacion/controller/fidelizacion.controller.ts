import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { ClienteAutenticado } from '../../../auth/clientes/cliente-jwt.service';
import { ClienteJwtAuthGuard } from '../../../auth/clientes/guards/cliente-jwt-auth.guard';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { Roles } from '../../../auth/roles/roles.decorator';
import { RolesGuard } from '../../../auth/roles/roles.guard';
import {
  ClienteRecompensasResponseDto,
  ConfiguracionFidelizacionResponseDto,
  ConfigurarFidelizacionDto,
  VincularReservaInvitadoDto,
} from '../dto/fidelizacion-gestion.dto';
import {
  RecompensaTarjetaDto,
  TarjetaFidelizacionResponseDto,
} from '../dto/tarjeta-fidelizacion-response.dto';
import { FidelizacionService } from '../service/fidelizacion.service';

interface RequestConCliente {
  cliente: ClienteAutenticado;
}

/**
 * Consulta de la tarjeta de fidelización del cliente (HE-11-HU-03/HU-04).
 *
 * No hay endpoints de escritura: las insignias las acredita el servidor al
 * completar una reserva y la tarjeta se crea sola. El `clienteId` de la ruta
 * debe coincidir con el del token, de modo que nadie pueda leer la tarjeta de
 * otra persona.
 */
@ApiTags('Fidelización')
@Controller('fidelizacion')
export class FidelizacionController {
  constructor(private readonly fidelizacionService: FidelizacionService) {}

  @Get('tarjetas/:clienteId')
  @UseGuards(ClienteJwtAuthGuard)
  @ApiBearerAuth()
  @ApiParam({ name: 'clienteId', example: 7 })
  @ApiOperation({
    summary: 'Consultar el progreso de mi tarjeta de fidelización',
    description:
      'Devuelve la meta de insignias, el progreso del ciclo actual ("n de 10"), los ciclos completados y las recompensas emitidas. Solo permite consultar la tarjeta del cliente autenticado.',
  })
  @ApiOkResponse({ type: TarjetaFidelizacionResponseDto })
  @ApiForbiddenResponse({
    description: 'El cliente intenta consultar la tarjeta de otra persona',
  })
  async obtenerTarjeta(
    @Req() req: RequestConCliente,
    @Param('clienteId', ParseIntPipe) clienteId: number,
  ): Promise<TarjetaFidelizacionResponseDto> {
    return this.fidelizacionService.obtenerProgreso(
      clienteId,
      req.cliente.clienteId,
    );
  }

  @Get('configuracion')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPERADMIN', 'ADMINISTRADOR')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Consultar la configuración de sellos y premios de la tarjeta',
  })
  @ApiOkResponse({ type: ConfiguracionFidelizacionResponseDto })
  async obtenerConfiguracion(): Promise<ConfiguracionFidelizacionResponseDto> {
    return this.fidelizacionService.obtenerConfiguracion();
  }

  @Put('configuracion')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPERADMIN', 'ADMINISTRADOR')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Configurar meta de sellos y premios por posición de la tarjeta',
  })
  @ApiOkResponse({ type: ConfiguracionFidelizacionResponseDto })
  async guardarConfiguracion(
    @Body() dto: ConfigurarFidelizacionDto,
  ): Promise<ConfiguracionFidelizacionResponseDto> {
    return this.fidelizacionService.guardarConfiguracion(dto);
  }

  @Get('recompensas')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPERADMIN', 'ADMINISTRADOR', 'BARBERO')
  @ApiBearerAuth()
  @ApiQuery({ name: 'termino', required: false, example: 'cliente@correo.com' })
  @ApiQuery({ name: 'telefono', required: false, example: '3001234567' })
  @ApiOperation({
    summary:
      'Buscar recompensas y progreso de fidelización por teléfono o correo',
  })
  @ApiOkResponse({ type: ClienteRecompensasResponseDto })
  @ApiNotFoundResponse({
    description: 'Cliente no encontrado en esta barbería',
  })
  async buscarRecompensas(
    @Query('termino') termino?: string,
    @Query('telefono') telefono?: string,
  ): Promise<ClienteRecompensasResponseDto> {
    return this.fidelizacionService.buscarRecompensasPorTelefono(
      termino ?? telefono ?? '',
    );
  }

  @Post('reservas-invitado/vincular')
  @UseGuards(ClienteJwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Vincular una reserva de invitado a la cuenta del cliente autenticado',
  })
  @ApiOkResponse({ type: TarjetaFidelizacionResponseDto })
  async vincularReservaInvitado(
    @Req() req: RequestConCliente,
    @Body() dto: VincularReservaInvitadoDto,
  ): Promise<TarjetaFidelizacionResponseDto> {
    return this.fidelizacionService.vincularReservaInvitado(
      req.cliente.clienteId,
      dto.reservaId,
      dto.tokenGestion,
    );
  }

  @Patch('recompensas/:recompensaId/canjear')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPERADMIN', 'ADMINISTRADOR', 'BARBERO')
  @ApiBearerAuth()
  @ApiParam({ name: 'recompensaId', example: 12 })
  @ApiOperation({
    summary: 'Marcar una recompensa disponible como canjeada',
  })
  @ApiOkResponse({ type: RecompensaTarjetaDto })
  async canjearRecompensa(
    @Param('recompensaId', ParseIntPipe) recompensaId: number,
  ): Promise<RecompensaTarjetaDto> {
    return this.fidelizacionService.canjearRecompensa(recompensaId);
  }
}
