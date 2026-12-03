import { AdminHistoryService } from './history/admin-history.service';
import { AdminHistoryQueryDto } from './history/admin-history.dto';
import { AssessmentPublicationService } from './publication/publication.service';
import { AnthropometryPdfService } from './pdf/pdf.service';
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import { Request } from 'express';
import { AssessmentFinalizationService } from './finalization/finalization.service';
import {
  AssessmentRevisionActionDto,
  ReopenAssessmentDto,
} from './finalization/finalization.dto';
import { AssessmentDraftService } from './drafts/draft.service';
import { AssessmentDetailResponse } from './drafts/draft-response';
import {
  CreateAssessmentDraftDto,
  UpdateAssessmentDraftDto,
  PositiveAnthropometryIdPipe,
} from './drafts/draft.dto';
import { LoginPayload } from '../dtos/loginPayload.dto';
import { CalculationPreviewDto } from './preview/calculation-preview.dto';
import {
  CalculationPreviewResponse,
  CalculationPreviewService,
} from './preview/calculation-preview.service';
import { Roles } from '../decorators/roles.decorator';
import { UserType } from '../utils/user-type.enum';
import { AnthropometryExceptionFilter } from './anthropometry-exception.filter';
import { ListProtocolsQueryDto } from './catalog/list-protocols-query.dto';
import { ProtocolCatalogService } from './catalog/protocol-catalog.service';
import { ProtocolCatalogResponse } from './catalog/protocol-catalog.types';

@Controller('anthropometry')
@UseFilters(AnthropometryExceptionFilter)
export class AnthropometryController {
  constructor(
    private readonly protocols: ProtocolCatalogService,
    private readonly previews: CalculationPreviewService,
    private readonly drafts: AssessmentDraftService,
    private readonly finalization: AssessmentFinalizationService,
    private readonly pdf: AnthropometryPdfService,
    private readonly publication: AssessmentPublicationService,
    private readonly history: AdminHistoryService,
  ) {}

  @Get('protocols')
  @Roles(UserType.Admin, UserType.Root, UserType.User)
  listProtocols(
    @Query() query: ListProtocolsQueryDto,
  ): ProtocolCatalogResponse {
    return this.protocols.list(query.includeInactive);
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  preview(
    @Body() input: CalculationPreviewDto,
    @Req() request: Request & { user?: LoginPayload },
  ): Promise<CalculationPreviewResponse> {
    return this.previews.preview(input, request.user?.userId);
  }

  @Post('assessments')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  createDraft(
    @Body() input: CreateAssessmentDraftDto,
    @Headers('idempotency-key') key: string,
    @Req() request: Request & { user?: LoginPayload },
  ): Promise<AssessmentDetailResponse> {
    return this.drafts.create(input, request.user?.userId, key);
  }

  @Get('assessments/:id/versions/:version')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  getVersion(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Param('version', new PositiveAnthropometryIdPipe('version'))
    version: number,
    @Req() request: Request & { user?: LoginPayload },
  ): Promise<AssessmentDetailResponse> {
    return this.drafts.get(id, version, request.user?.userId);
  }

  @Patch('assessments/:id/versions/:version')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  updateDraft(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Param('version', new PositiveAnthropometryIdPipe('version'))
    version: number,
    @Body() input: UpdateAssessmentDraftDto,
    @Req() request: Request & { user?: LoginPayload },
  ): Promise<AssessmentDetailResponse> {
    return this.drafts.update(id, version, input, request.user?.userId);
  }

  @Post('assessments/:id/versions/:version/finalize')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  finalize(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Param('version', new PositiveAnthropometryIdPipe('version'))
    version: number,
    @Body() input: AssessmentRevisionActionDto,
    @Headers('idempotency-key') key: string,
    @Req() request: Request & { user?: LoginPayload },
  ): Promise<AssessmentDetailResponse> {
    return this.finalization.finalize(
      id,
      version,
      input,
      request.user?.userId,
      key,
    );
  }

  @Post('assessments/:id/versions/:version/reopen')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  reopen(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Param('version', new PositiveAnthropometryIdPipe('version'))
    version: number,
    @Body() input: ReopenAssessmentDto,
    @Headers('idempotency-key') key: string,
    @Req() request: Request & { user?: LoginPayload },
  ): Promise<AssessmentDetailResponse> {
    return this.finalization.reopen(
      id,
      version,
      input,
      request.user?.userId,
      key,
    );
  }
  @Get('assessments/:id/versions/:version/pdf')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root, UserType.User)
  pdfStatus(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Param('version', new PositiveAnthropometryIdPipe('version'))
    version: number,
    @Req() request: Request & { user?: LoginPayload },
  ) {
    return this.pdf.status(id, version, request.user);
  }

  @Post('assessments/:id/versions/:version/pdf/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  retryPdf(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Param('version', new PositiveAnthropometryIdPipe('version'))
    version: number,
    @Body() input: AssessmentRevisionActionDto,
    @Headers('idempotency-key') key: string,
    @Req() request: Request & { user?: LoginPayload },
  ) {
    return this.pdf.retry(id, version, input, request.user, key);
  }

  @Get('assessments/:id/versions/:version/pdf/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Roles(UserType.Admin, UserType.Root, UserType.User)
  downloadPdf(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Param('version', new PositiveAnthropometryIdPipe('version'))
    version: number,
    @Req() request: Request & { user?: LoginPayload },
  ) {
    return this.pdf.download(id, version, request.user);
  }
  @Post('assessments/:id/versions/:version/publish')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  publish(
    @Param('id', new PositiveAnthropometryIdPipe('id')) id: number,
    @Param('version', new PositiveAnthropometryIdPipe('version'))
    version: number,
    @Body() input: AssessmentRevisionActionDto,
    @Headers('idempotency-key') key: string,
    @Req() request: Request & { user?: LoginPayload },
  ): Promise<AssessmentDetailResponse> {
    return this.publication.publish(
      id,
      version,
      input,
      request.user?.userId,
      key,
    );
  }
  @Get('customers/:customerId/assessments')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.Admin, UserType.Root)
  listHistory(
    @Param('customerId', new PositiveAnthropometryIdPipe('customerId'))
    customerId: number,
    @Query() query: AdminHistoryQueryDto,
    @Req() request: Request & { user?: LoginPayload },
  ) {
    return this.history.list(customerId, query, request.user?.userId);
  }
}
