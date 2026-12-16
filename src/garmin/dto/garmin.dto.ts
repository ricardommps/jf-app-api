import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class GarminCallbackDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  state: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  error?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  error_description?: string;
}

class GarminUserNotificationDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  userId: string;
}

class GarminPermissionNotificationDto extends GarminUserNotificationDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  permissions: string[];

  @IsInt()
  @Min(0)
  changeTimeInSeconds: number;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  summaryId?: string;
}

export class GarminNotificationDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GarminUserNotificationDto)
  deregistrations?: GarminUserNotificationDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GarminPermissionNotificationDto)
  userPermissionsChange?: GarminPermissionNotificationDto[];
}
