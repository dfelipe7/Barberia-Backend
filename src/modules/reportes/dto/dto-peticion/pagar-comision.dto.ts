import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/** Registro del pago de la comisión de una reserva (HE-09-HU-07). */
export class PagarComisionDto {
  @ApiProperty({
    example: 42,
    description: 'Identificador de la reserva completada',
  })
  @Type(() => Number)
  @IsInt({
    message: 'El identificador de la reserva debe ser un número entero',
  })
  @Min(1, { message: 'El identificador de la reserva debe ser positivo' })
  reservaId: number;
}
