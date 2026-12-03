import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiNegocioHeader } from '../../../common/decorators/api-negocio-header.decorator';
import { RegistrarCalificacionDto } from '../dto/dto-peticion/registrar-calificacion.dto';
import {
  PATRON_TOKEN_CALIFICACION,
  TokenCalificacionQueryDto,
} from '../dto/dto-peticion/token-calificacion.dto';
import {
  CalificacionRegistradaResponseDto,
  ValidacionInvitacionResponseDto,
} from '../dto/dto-respuesta/calificacion-response.dto';
import {
  CalificacionesService,
  MENSAJE_INVITACION_INVALIDA,
} from '../service/calificaciones.service';

/**
 * Calificación del servicio por parte del cliente.
 *
 * Estas rutas son públicas a propósito: el token de la invitación ES la
 * credencial. No reciben `negocioId`, `reservaId` ni `clienteId`: todo se
 * deriva del token, de modo que no se pueden manipular identificadores.
 */
@ApiTags('Calificaciones')
@Controller('calificaciones/invitacion')
@ApiNegocioHeader()
export class InvitacionCalificacionController {
  constructor(private readonly calificacionesService: CalificacionesService) {}

  @Get()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Validar un enlace de calificación',
    description:
      'Comprueba que el token existe, no venció, no se usó y que la reserva está COMPLETED. Devuelve solo los datos mínimos de la reserva.',
  })
  @ApiQuery({
    name: 'token',
    required: false,
    description: 'Token de la invitación (alternativa a X-Rating-Token)',
  })
  @ApiOkResponse({ type: ValidacionInvitacionResponseDto })
  @ApiBadRequestResponse({
    description: 'Token inválido, vencido o reserva no calificable',
  })
  @ApiConflictResponse({
    description: 'El enlace ya se usó o la reserva ya fue calificada',
  })
  async validar(
    @Headers('x-rating-token') cabecera: string | undefined,
    @Query() query: TokenCalificacionQueryDto,
  ): Promise<ValidacionInvitacionResponseDto> {
    return this.calificacionesService.validarInvitacion(
      this.resolverToken(cabecera, query),
    );
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Registrar la calificación de una reserva completada',
    description:
      'Registra una valoración de 1 a 5 estrellas (comentario opcional) y consume el token en la misma transacción. Una reserva solo puede calificarse una vez.',
  })
  @ApiHeader({
    name: 'X-Rating-Token',
    required: false,
    description: 'Token de la invitación (alternativa al query token)',
  })
  @ApiQuery({
    name: 'token',
    required: false,
    description: 'Token de la invitación (alternativa a X-Rating-Token)',
  })
  @ApiCreatedResponse({ type: CalificacionRegistradaResponseDto })
  @ApiBadRequestResponse({
    description: 'Token inválido o datos de la valoración incorrectos',
  })
  @ApiConflictResponse({
    description: 'El enlace ya se usó o la reserva ya fue calificada',
  })
  async registrar(
    @Headers('x-rating-token') cabecera: string | undefined,
    @Query() query: TokenCalificacionQueryDto,
    @Body() dto: RegistrarCalificacionDto,
  ): Promise<CalificacionRegistradaResponseDto> {
    return this.calificacionesService.registrarCalificacion(
      this.resolverToken(cabecera, query),
      dto,
    );
  }

  /** La cabecera tiene prioridad; si ninguna vía trae un token válido, 400. */
  private resolverToken(
    cabecera: string | undefined,
    query: TokenCalificacionQueryDto,
  ): string {
    const token = (cabecera?.trim() || query.token?.trim() || '').trim();

    if (!PATRON_TOKEN_CALIFICACION.test(token)) {
      throw new BadRequestException(MENSAJE_INVITACION_INVALIDA);
    }

    return token;
  }
}
