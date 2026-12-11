import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  Max,
  Min,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { HistoryPageQueryDto } from '../history/history-query.dto';
import {
  PERIMETRY_KEYS,
  SKINFOLD_KEYS,
  RESULT_UNITS,
} from '../entities/anthropometry.enums';
export const EVOLUTION_METRICS = [
  'weightKg',
  'heightCm',
  ...Object.keys(RESULT_UNITS),
  ...PERIMETRY_KEYS.map((k) => `perimetry.${k}`),
  ...SKINFOLD_KEYS.map((k) => `skinfolds.${k}`),
];
export class EvolutionWindowDto extends HistoryPageQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(100)
  last?: number;
}
export class EvolutionBatchDto extends EvolutionWindowDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(EVOLUTION_METRICS.length)
  @ArrayUnique()
  @IsIn(EVOLUTION_METRICS, { each: true })
  metrics: string[];
}
export class EvolutionQueryDto extends EvolutionWindowDto {
  @IsIn(EVOLUTION_METRICS)
  metric: string;
}
export class ComparisonVersionDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  id: number;
  @IsInt()
  @Min(1)
  @Max(2147483647)
  version: number;
}
export class ComparisonInputDto {
  @IsIn(EVOLUTION_METRICS)
  metric: string;
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @ArrayUnique((value: ComparisonVersionDto) => value?.id)
  @ValidateNested({ each: true })
  @Type(() => ComparisonVersionDto)
  assessments: ComparisonVersionDto[];
}
