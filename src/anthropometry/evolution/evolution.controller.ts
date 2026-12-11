import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { Request } from 'express';
import { Roles } from '../../decorators/roles.decorator';
import { LoginPayload } from '../../dtos/loginPayload.dto';
import { UserType } from '../../utils/user-type.enum';
import { AnthropometryExceptionFilter } from '../anthropometry-exception.filter';
import { PositiveAnthropometryIdPipe } from '../drafts/draft.dto';
import { StudentEmptyQueryDto } from '../student/student.dto';
import {
  ComparisonInputDto,
  EvolutionQueryDto,
  EvolutionBatchDto,
} from './evolution.dto';
import { AnthropometryEvolutionService } from './evolution.service';
type ActorRequest = Request & { user?: LoginPayload };
@Controller('anthropometry')
@UseFilters(AnthropometryExceptionFilter)
export class AnthropometryEvolutionController {
  constructor(private readonly evolution: AnthropometryEvolutionService) {}
  @Get('customers/:customerId/evolution')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  adminEvolution(
    @Param('customerId', new PositiveAnthropometryIdPipe('customerId'))
    id: number,
    @Query() query: EvolutionQueryDto,
    @Req() req: ActorRequest,
  ) {
    return this.evolution.evolution(query, req.user, id);
  }
  @Post('customers/:customerId/evolution/batch')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  adminEvolutionBatch(
    @Param('customerId', new PositiveAnthropometryIdPipe('customerId'))
    id: number,
    @Query() _query: StudentEmptyQueryDto,
    @Body() input: EvolutionBatchDto,
    @Req() req: ActorRequest,
  ) {
    return this.evolution.batch(input, req.user, id);
  }
  @Post('customers/:customerId/comparison')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  adminComparison(
    @Param('customerId', new PositiveAnthropometryIdPipe('customerId'))
    id: number,
    @Query() _query: StudentEmptyQueryDto,
    @Body() input: ComparisonInputDto,
    @Req() req: ActorRequest,
  ) {
    return this.evolution.compare(input, req.user, id);
  }
  @Get('me/evolution')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.User)
  studentEvolution(
    @Query() query: EvolutionQueryDto,
    @Req() req: ActorRequest,
  ) {
    return this.evolution.evolution(query, req.user);
  }
  @Post('me/evolution/batch')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.User)
  studentEvolutionBatch(
    @Query() _query: StudentEmptyQueryDto,
    @Body() input: EvolutionBatchDto,
    @Req() req: ActorRequest,
  ) {
    return this.evolution.batch(input, req.user);
  }
  @Post('me/comparison')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.User)
  studentComparison(
    @Query() _query: StudentEmptyQueryDto,
    @Body() input: ComparisonInputDto,
    @Req() req: ActorRequest,
  ) {
    return this.evolution.compare(input, req.user);
  }
}
