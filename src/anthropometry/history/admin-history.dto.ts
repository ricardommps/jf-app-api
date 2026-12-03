import {
  IsEnum,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  AssessmentStatus,
  AnthropometryProtocol,
} from '../entities/anthropometry.enums';
import { HistoryPageQueryDto } from './history-query.dto';

export class AdminHistoryQueryDto extends HistoryPageQueryDto {
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(AssessmentStatus)
  status?: AssessmentStatus;

  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(AnthropometryProtocol)
  protocol?: AnthropometryProtocol;

  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  protocolVersion?: string;
}
