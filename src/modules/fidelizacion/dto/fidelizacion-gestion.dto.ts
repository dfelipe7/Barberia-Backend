import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  HitoFidelizacionDto,
  RecompensaTarjetaDto,
  TarjetaActualDto,
  TarjetaCompletadaDto,
} from './tarjeta-fidelizacion-response.dto';

export class HitoFidelizacionInputDto {
  @ApiProperty({ example: 3, minimum: 1, maximum: 100 })
  @IsInt()
  @Min(1)
  @Max(100)
  posicion: number;

  @ApiProperty({ example: 'Bebida gratis', maxLength: 255 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  descripcion: string;
}

export class ConfigurarFidelizacionDto {
  @ApiProperty({ example: 10, minimum: 1, maximum: 100 })
  @IsInt()
  @Min(1)
  @Max(100)
  meta: number;

  @ApiProperty({ type: [HitoFidelizacionInputDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HitoFidelizacionInputDto)
  hitos: HitoFidelizacionInputDto[];
}

export class ConfiguracionFidelizacionResponseDto {
  @ApiProperty({ example: 10 })
  meta: number;

  @ApiProperty({ type: [HitoFidelizacionDto] })
  hitos: HitoFidelizacionDto[];
}

export class ClienteResumenFidelizacionDto {
  @ApiProperty({ example: 7 })
  id: number;

  @ApiProperty({ example: 'Juan' })
  nombre: string;

  @ApiProperty({ example: 'Pérez', nullable: true })
  apellido: string | null;

  @ApiProperty({ example: '3001234567', nullable: true })
  telefono: string | null;

  @ApiProperty({ example: 'cliente@correo.com', nullable: true })
  email: string | null;
}

export class ClienteRecompensasResponseDto {
  @ApiProperty({ type: ClienteResumenFidelizacionDto })
  cliente: ClienteResumenFidelizacionDto;

  @ApiProperty({ example: 10 })
  meta: number;

  @ApiProperty({ type: TarjetaActualDto })
  tarjetaActual: TarjetaActualDto;

  @ApiProperty({ type: [TarjetaCompletadaDto] })
  tarjetasCompletadas: TarjetaCompletadaDto[];

  @ApiProperty({ type: [RecompensaTarjetaDto] })
  recompensas: RecompensaTarjetaDto[];
}

export class VincularReservaInvitadoDto {
  @ApiProperty({ example: 89, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  reservaId: number;

  @ApiProperty({ example: 'c7c514666028fa220ea22f...' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  tokenGestion: string;
}
