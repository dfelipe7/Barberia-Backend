import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ClienteAutenticado } from '../../../auth/clientes/cliente-jwt.service';
import { ClienteJwtAuthGuard } from '../../../auth/clientes/guards/cliente-jwt-auth.guard';
import { TarjetaFidelizacionResponseDto } from '../dto/tarjeta-fidelizacion-response.dto';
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
}
