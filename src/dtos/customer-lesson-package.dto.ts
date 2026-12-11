import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  CustomerLessonPackageClassStatus,
  CustomerLessonPackageClassType,
  CustomerLessonPackageStatus,
} from '../entities/customer-lesson-package.enums';

export class CreateCustomerLessonPackageClassDto {
  @IsDateString()
  @IsNotEmpty()
  scheduledDate: string;

  @IsString()
  @IsOptional()
  scheduledTime?: string;

  @IsEnum(CustomerLessonPackageClassType)
  @IsNotEmpty()
  type: CustomerLessonPackageClassType;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  notes?: string;
}

export class CreateCustomerLessonPackageDto {
  @Type(() => Number)
  @IsInt()
  @IsNotEmpty()
  customerId: number;

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  createdById?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  warnings?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  lessonUnitPrice: number;

  @IsEnum(CustomerLessonPackageStatus)
  @IsOptional()
  status?: CustomerLessonPackageStatus;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateCustomerLessonPackageClassDto)
  classes: CreateCustomerLessonPackageClassDto[];
}

export class UpdateCustomerLessonPackageDto {
  @IsString()
  @IsOptional()
  @MaxLength(120)
  title?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  warnings?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  @IsOptional()
  lessonUnitPrice?: number;

  @IsEnum(CustomerLessonPackageStatus)
  @IsOptional()
  status?: CustomerLessonPackageStatus;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => CreateCustomerLessonPackageClassDto)
  addClasses?: CreateCustomerLessonPackageClassDto[];

  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @IsOptional()
  removeClassIds?: number[];
}

export class AddCustomerLessonPackageClassesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateCustomerLessonPackageClassDto)
  classes: CreateCustomerLessonPackageClassDto[];
}

export class UpdateCustomerLessonPackageClassDto {
  @IsDateString()
  @IsOptional()
  scheduledDate?: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, {
    message: 'Informe um horário válido no formato HH:mm.',
  })
  @IsOptional()
  scheduledTime?: string | null;

  @IsEnum(CustomerLessonPackageClassType)
  @IsOptional()
  type?: CustomerLessonPackageClassType;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  notes?: string;
}

export class UpdateCustomerLessonPackageStatusDto {
  @IsEnum(CustomerLessonPackageStatus)
  @IsNotEmpty()
  status: CustomerLessonPackageStatus;
}

export class UpdateCustomerLessonPackageClassStatusDto {
  @IsEnum(CustomerLessonPackageClassStatus)
  @IsNotEmpty()
  status: CustomerLessonPackageClassStatus;
}

export class MarkCustomerLessonPackageClassPendingDto {
  @IsDateString()
  @IsOptional()
  rescheduledDate?: string;

  @IsString()
  @IsOptional()
  rescheduledTime?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  justification?: string;
}

export class ListCustomerLessonPackagePendingClassesQueryDto {
  @Type(() => Number)
  @IsInt()
  @IsOptional()
  customerId?: number;

  @Type(() => Number)
  @IsInt()
  @IsOptional()
  packageId?: number;
}

export class ListCustomerLessonPackageCalendarQueryDto {
  @Type(() => Number)
  @IsInt()
  @IsOptional()
  customerId?: number;

  @IsDateString()
  @IsNotEmpty()
  startDate: string;

  @IsDateString()
  @IsNotEmpty()
  endDate: string;
}
