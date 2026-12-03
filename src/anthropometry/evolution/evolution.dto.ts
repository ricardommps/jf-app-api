import { Type } from 'class-transformer';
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
export class EvolutionQueryDto extends HistoryPageQueryDto {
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
