import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';

export class ListProtocolsQueryDto {
  // Boolean('false') is true: only accept literal true/false here.
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  includeInactive = false;
}
