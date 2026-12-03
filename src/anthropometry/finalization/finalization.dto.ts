import { IsInt, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export class AssessmentRevisionActionDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  expectedRevision: number;
}
export class ReopenAssessmentDto extends AssessmentRevisionActionDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  reason: string;
}
