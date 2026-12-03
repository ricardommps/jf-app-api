import { Type } from 'class-transformer';
import {
  Allow,
  IsDefined,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  AnthropometryProtocol,
  EquationSex,
} from '../entities/anthropometry.enums';

// Field structure lives here; measure/date validation remains in the shared BACK-05 engine.
export class PreviewPerimetryDto {
  @Allow()
  shoulders?: number | null;

  @Allow()
  chest?: number | null;

  @Allow()
  abdomen?: number | null;

  @Allow()
  waist?: number | null;

  @Allow()
  hip?: number | null;

  @Allow()
  neck?: number | null;

  @Allow()
  wrist?: number | null;

  @Allow()
  rightArmRelaxed?: number | null;

  @Allow()
  leftArmRelaxed?: number | null;

  @Allow()
  rightArmContracted?: number | null;

  @Allow()
  leftArmContracted?: number | null;

  @Allow()
  rightThigh?: number | null;

  @Allow()
  leftThigh?: number | null;

  @Allow()
  rightCalf?: number | null;

  @Allow()
  leftCalf?: number | null;
}

export class PreviewSkinfoldsDto {
  @Allow()
  subscapular?: number | null;

  @Allow()
  triceps?: number | null;

  @Allow()
  biceps?: number | null;

  @Allow()
  chest?: number | null;

  @Allow()
  midaxillary?: number | null;

  @Allow()
  abdominal?: number | null;

  @Allow()
  suprailiac?: number | null;

  @Allow()
  thigh?: number | null;

  @Allow()
  calf?: number | null;
}

export class PreviewProtocolDto {
  @IsEnum(AnthropometryProtocol)
  code: AnthropometryProtocol;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  version: string;
}

export class CalculationPreviewDto {
  @IsDefined()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  customerId: number;

  @IsDefined()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  assessmentDate: string;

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
