import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { Request } from 'express';
import { LoginPayload } from '../../dtos/loginPayload.dto';
import { Roles } from '../../decorators/roles.decorator';
import { UserType } from '../../utils/user-type.enum';
import { AnthropometryExceptionFilter } from '../anthropometry-exception.filter';
import { PositiveAnthropometryIdPipe } from '../drafts/draft.dto';
import { AnthropometryPdfService } from '../pdf/pdf.service';
import { StudentHistoryQueryDto, StudentEmptyQueryDto } from './student.dto';
import { StudentAnthropometryService } from './student.service';

type StudentRequest = Request & { user?: LoginPayload };
@Controller('anthropometry/me')
@UseFilters(AnthropometryExceptionFilter)
@Roles(UserType.User)
export class StudentAnthropometryController {
  constructor(
    private readonly students: StudentAnthropometryService,
    private readonly pdf: AnthropometryPdfService,
  ) {}
  @Get('latest')
  @Header('Cache-Control', 'no-store')
  latest(
    @Query() _query: StudentEmptyQueryDto,
    @Req() request: StudentRequest,
  ) {
    return this.students.latest(request.user);
  }

  @Get('assessments')
  @Header('Cache-Control', 'no-store')
  list(@Query() query: StudentHistoryQueryDto, @Req() request: StudentRequest) {
    return this.students.list(query, request.user);
  }

  @Get('assessments/:id')
  @Header('Cache-Control', 'no-store')
  detail(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Query() _query: StudentEmptyQueryDto,
    @Req() request: StudentRequest,
  ) {
    return this.students.get(id, request.user);
  }

  @Get('assessments/:id/pdf')
  @Header('Cache-Control', 'no-store')
  pdfStatus(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Query() _query: StudentEmptyQueryDto,
    @Req() request: StudentRequest,
  ) {
    return this.pdf.status(id, undefined, request.user);
  }

  @Get('assessments/:id/pdf/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  pdfFile(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Query() _query: StudentEmptyQueryDto,
    @Req() request: StudentRequest,
  ) {
    return this.pdf.download(id, undefined, request.user);
  }
}
