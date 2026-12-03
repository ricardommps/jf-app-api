import { Transform } from 'class-transformer';
import { IsInt, Max, Min, ValidateBy, ValidateIf } from 'class-validator';
import { validCivilDate } from '../calculation/calculation-input';

// Reject arrays, blanks, decimals, scientific notation and implicit object coercion.
const integerQuery = ({ value }: { value: unknown }) =>
  typeof value === 'string' && /^[0-9]+$/.test(value) ? Number(value) : value;
export class HistoryPageQueryDto {
  @Transform(integerQuery)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  page = 1;

  @Transform(integerQuery)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;

  @ValidateIf((_o, v) => v !== undefined)
  @ValidateBy({
    name: 'civilDate',
    validator: {
      validate: validCivilDate,
      defaultMessage: () =>
        'from deve ser uma data válida no formato YYYY-MM-DD.',
    },
  })
  from?: string;

  @ValidateIf((_o, v) => v !== undefined)
  @ValidateBy({
    name: 'civilDate',
    validator: {
      validate: validCivilDate,
      defaultMessage: () =>
        'to deve ser uma data válida no formato YYYY-MM-DD.',
    },
  })
  to?: string;
}
