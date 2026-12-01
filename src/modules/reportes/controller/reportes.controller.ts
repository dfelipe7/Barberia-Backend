import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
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
  FiltroReportesDto,
  FiltroServiciosDto,
} from '../dto/dto-peticion/filtro-reportes.dto';
import { PagarComisionDto } from '../dto/dto-peticion/pagar-comision.dto';
import {
  ComisionesResponseDto,
  IngresosResponseDto,
  PagoComisionResponseDto,
  ServiciosResponseDto,
} from '../dto/dto-respuesta/reportes-response.dto';
import { ReportesService } from '../service/reportes.service';

interface PeticionPersonal {
  user?: { id?: number | string; sub?: number | string; roles?: string[] };
}

/** Reportes financieros de la barbería activa (HE-09). */
@ApiTags('Reportes')
@Controller('reportes')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@ApiNegocioHeader()
export class ReportesController {
  constructor(private readonly reportesService: ReportesService) {}

  /** HE-09-HU-01/HU-02/HU-03. */
  @Get('ingresos')
  @Roles('SUPERADMIN', 'ADMINISTRADOR')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Consultar ingresos totales, por rango y por barbero',
    description:
      'Suma el precio reservado de las reservas COMPLETADAS de la barbería activa. Sin filtros devuelve el total histórico; desde/hasta filtran por la fecha de la cita y barberoId desglosa el resultado.',
  })
  @ApiOkResponse({ type: IngresosResponseDto })
  @ApiForbiddenResponse({ description: 'Rol insuficiente' })
  async obtenerIngresos(
    @Query() filtro: FiltroReportesDto,
  ): Promise<IngresosResponseDto> {
    return this.reportesService.obtenerIngresos(filtro);
  }

  /** HE-09-HU-04. */
  @Get('servicios')
  @Roles('SUPERADMIN', 'ADMINISTRADOR', 'BARBERO')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Listar servicios realizados (reservas completadas)',
    description:
      'Administradores ven todos los servicios de la barbería; un barbero solo puede ver los suyos, resueltos desde el token (nunca desde el parámetro barberoId).',
  })
  @ApiOkResponse({ type: ServiciosResponseDto })
  @ApiForbiddenResponse({ description: 'Rol insuficiente o barbero ajeno' })
  async obtenerServicios(
    @Query() filtro: FiltroServiciosDto,
    @Req() req: PeticionPersonal,
  ): Promise<ServiciosResponseDto> {
    return this.reportesService.obtenerServicios(
      filtro,
      req.user,
      req.user?.roles,
    );
  }

  /** HE-09-HU-05/HU-06/HU-07. */
  @Get('comisiones')
  @Roles('SUPERADMIN', 'ADMINISTRADOR')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Consultar liquidación, caja neta y comisiones pendientes',
    description:
      'Calcula la comisión de cada reserva con el porcentaje congelado al completar (o el vigente en reservas históricas), la caja neta (ingresos menos comisiones) y el detalle de comisiones aún no pagadas.',
  })
  @ApiOkResponse({ type: ComisionesResponseDto })
  @ApiForbiddenResponse({ description: 'Rol insuficiente' })
  async obtenerComisiones(
    @Query() filtro: FiltroReportesDto,
  ): Promise<ComisionesResponseDto> {
    return this.reportesService.obtenerComisiones(filtro);
  }

  /** Registro de pago que alimenta HU-07. */
  @Post('comisiones/pagar')
  @Roles('SUPERADMIN', 'ADMINISTRADOR')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Registrar el pago de la comisión de una reserva',
    description:
      'Marca como pagada la comisión de una reserva COMPLETADA. El índice único (negocioId, reservaId) impide cobrarla dos veces.',
  })
  @ApiOkResponse({ type: PagoComisionResponseDto })
  @ApiNotFoundResponse({ description: 'La reserva no existe en este negocio' })
  @ApiConflictResponse({
    description: 'La reserva no está completada o la comisión ya fue pagada',
  })
  @ApiForbiddenResponse({ description: 'Rol insuficiente' })
  async pagarComision(
    @Body() dto: PagarComisionDto,
  ): Promise<PagoComisionResponseDto> {
    return this.reportesService.pagarComision(dto.reservaId);
  }
}
