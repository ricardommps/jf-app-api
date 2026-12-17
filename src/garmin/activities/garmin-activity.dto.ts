import { Type } from 'class-transformer';
import {
  IsBoolean,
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

export class GarminResolveDto {
  @IsString() @MaxLength(5000) sharedText: string;
}
export class GarminActivityListDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 30;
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
}
