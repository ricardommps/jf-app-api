import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsArray,
  ArrayMaxSize,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class GarminActivityListDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 30;
}
export class GarminMatchDto extends GarminActivityListDto {
  @IsString()
  @Matches(/^(?:[0-9a-fA-F-]{36}|[1-9][0-9]{0,8})$/)
  workoutId: string;
  @IsIn(['workouts', 'workout']) workoutSource: 'workouts' | 'workout';
  @IsBoolean() outdoor: boolean;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  executionDate?: string;
}
export class GarminFinalizeDto {
  @IsString()
  @Matches(/^(?:[0-9a-fA-F-]{36}|[1-9][0-9]{0,15})$/)
  workoutId: string;
  @IsIn(['workouts', 'workout']) workoutSource: 'workouts' | 'workout';
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(10) rpe?:
    | number
    | null;
  @IsOptional() @IsString() @MaxLength(5000) comments?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1e7) distanceMeters?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(2592000) timerSeconds?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(3600) paceSecondsPerKm?: number | null;
  @IsOptional() @IsBoolean() outdoor?: boolean;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsNumber({}, { each: true })
  @Min(0, { each: true })
  @Max(1e6, { each: true })
  intensities?: number[];
  @IsOptional() @IsIn(['pace', 'km']) unitMeasurement?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(2592000) warmUpDuration?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1e6) warmUpIntensities?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(2592000) coolDownDuration?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1e6) coolDownIntensities?: number;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  executionDate?: string;
}
