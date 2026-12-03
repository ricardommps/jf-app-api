import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  Allow,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { EquationSex } from '../entities/anthropometry.enums';
import {
  CalculationPreviewDto,
  PreviewPerimetryDto,
  PreviewProtocolDto,
  PreviewSkinfoldsDto,
} from '../preview/calculation-preview.dto';

export class CreateAssessmentDraftDto extends CalculationPreviewDto {}

export class UpdateAssessmentDraftDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  expectedRevision: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  assessmentDate?: string;
  @Allow()
  birthDate?: string | null;
  @Allow()
  equationSex?: EquationSex | null;
  @Allow()
  weightKg?: number | null;
  @Allow()
  heightCm?: number | null;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => PreviewProtocolDto)
  protocol?: PreviewProtocolDto | null;
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => PreviewPerimetryDto)
  perimetry?: PreviewPerimetryDto;
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => PreviewSkinfoldsDto)
  skinfolds?: PreviewSkinfoldsDto;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  interpretation?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  conclusion?: string | null;
}

@Injectable()
export class PositiveAnthropometryIdPipe implements PipeTransform {
  constructor(private readonly field: string) {}
  transform(value: string): number {
    if (
      !/^\d+$/.test(value) ||
      !Number.isSafeInteger(Number(value)) ||
      Number(value) <= 0 ||
      Number(value) > 2147483647
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Confira os campos informados.',
        errors: [
          {
            field: this.field,
            code: 'INVALID_VALUE',
            message: 'Identificador inválido.',
          },
        ],
      });
    }
    return Number(value);
  }
}
