import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { Roles } from '../../../auth/roles/roles.decorator';
import { RolesGuard } from '../../../auth/roles/roles.guard';
import { ApiNegocioHeader } from '../../../common/decorators/api-negocio-header.decorator';
import {
  FiltroCalificacionesDto,
  FiltroEstadisticasDto,
} from '../dto/dto-peticion/filtro-calificaciones.dto';
import {
  CalificacionAdminResponseDto,
  ListadoCalificacionesResponseDto,
} from '../dto/dto-respuesta/calificacion-response.dto';
import {
  EstadisticasBarberosResponseDto,
  EstadisticasGeneralesResponseDto,
  EstadisticasServiciosResponseDto,
} from '../dto/dto-respuesta/estadisticas-response.dto';
import { CalificacionesService } from '../service/calificaciones.service';

/**
 * Consulta administrativa de calificaciones.
 *
 * Solo SUPERADMIN y ADMINISTRADOR. Los datos se acotan siempre al negocio
 * activo mediante el contexto multitenant; no se acepta `negocioId` en la
 * petición.
 */
@ApiTags('Calificaciones')
@Controller('calificaciones')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPERADMIN', 'ADMINISTRADOR')
@ApiBearerAuth()
@ApiNegocioHeader()
export class CalificacionesAdminController {
  constructor(private readonly calificacionesService: CalificacionesService) {}

  @Get('estadisticas')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Estadísticas generales de calificaciones',
    description:
      'Promedio, total, distribución de estrellas y participación sobre las reservas COMPLETED del negocio activo.',
  })
  @ApiOkResponse({ type: EstadisticasGeneralesResponseDto })
  @ApiForbiddenResponse({ description: 'Rol insuficiente' })
  async estadisticasGenerales(
    @Query() filtro: FiltroEstadisticasDto,
  ): Promise<EstadisticasGeneralesResponseDto> {
    return this.calificacionesService.obtenerEstadisticasGenerales(filtro);
  }

  @Get('estadisticas/barberos')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Estadísticas de calificaciones por profesional',
    description:
      'Promedio, total y distribución por barbero. Ordenado por promedio descendente.',
  })
  @ApiOkResponse({ type: EstadisticasBarberosResponseDto })
  @ApiForbiddenResponse({ description: 'Rol insuficiente' })
  async estadisticasBarberos(
    @Query() filtro: FiltroEstadisticasDto,
  ): Promise<EstadisticasBarberosResponseDto> {
    return this.calificacionesService.obtenerEstadisticasBarberos(filtro);
  }

  @Get('estadisticas/servicios')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Estadísticas de calificaciones por servicio',
    description:
      'Promedio, total y distribución por servicio. Ordenado por promedio descendente.',
  })
  @ApiOkResponse({ type: EstadisticasServiciosResponseDto })
  @ApiForbiddenResponse({ description: 'Rol insuficiente' })
  async estadisticasServicios(
    @Query() filtro: FiltroEstadisticasDto,
  ): Promise<EstadisticasServiciosResponseDto> {
    return this.calificacionesService.obtenerEstadisticasServicios(filtro);
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Listar calificaciones',
    description:
      'Listado paginado con filtros por barbero, servicio, reserva, estrellas y rango de fecha de registro.',
  })
  @ApiOkResponse({ type: ListadoCalificacionesResponseDto })
  @ApiBadRequestResponse({ description: 'Filtros o paginación inválidos' })
  @ApiForbiddenResponse({ description: 'Rol insuficiente' })
  async listar(
    @Query() filtro: FiltroCalificacionesDto,
  ): Promise<ListadoCalificacionesResponseDto> {
    return this.calificacionesService.listar(filtro);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Consultar una calificación por identificador' })
  @ApiOkResponse({ type: CalificacionAdminResponseDto })
  @ApiNotFoundResponse({ description: 'La calificación no existe' })
  @ApiForbiddenResponse({ description: 'Rol insuficiente' })
  async obtenerPorId(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<CalificacionAdminResponseDto> {
    return this.calificacionesService.obtenerPorId(id);
  }
}
