import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Roles } from '../../decorators/roles.decorator';
import { UserType } from '../../utils/user-type.enum';
import { GarminConfig } from '../garmin.config';
import { GarminActivitiesService } from './garmin-activities.service';
import {
  GarminActivityListDto,
  GarminFinalizeDto,
  GarminMatchDto,
} from './garmin-activity.dto';
import { GarminActivityFiles } from './garmin-files.service';
import { GarminActivityIngestion } from './garmin-ingestion.service';

@Controller('garmin')
export class GarminActivitiesController {
  constructor(
    private readonly activities: GarminActivitiesService,
    private readonly ingestion: GarminActivityIngestion,
    private readonly files: GarminActivityFiles,
    private readonly config: GarminConfig,
  ) {}
  private secret(secret: string) {
    const expected = Buffer.from(this.config.webhookSecret()),
      actual = Buffer.from(secret);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      throw new UnauthorizedException();
  }
  @Header('Cache-Control', 'no-store')
  @Post('activities/match')
  @HttpCode(200)
  @Roles(UserType.User)
  async match(@Req() req, @Body() dto: GarminMatchDto) {
    const result = await this.activities.match(req.user.userId, dto);
    // Retry only this student's due file jobs without delaying the form response.
    if (result.connected) this.files.schedule(req.user.userId);
    return result;
  }
  @Header('Cache-Control', 'no-store')
  @Get('activities')
  @Roles(UserType.User)
  list(@Req() req, @Query() q: GarminActivityListDto) {
    return this.activities.list(req.user.userId, q);
  }
  @Header('Cache-Control', 'no-store')
  @Get('activities/:id')
  @Roles(UserType.User)
  get(@Req() req, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.activities.get(req.user.userId, id);
  }
  @Header('Cache-Control', 'no-store')
  @Post('activities/:id/finalize')
  @HttpCode(200)
  @Roles(UserType.User)
  finalize(
    @Req() req,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: GarminFinalizeDto,
  ) {
    return this.activities.finalize(req.user.userId, id, dto);
  }
  @Header('Cache-Control', 'no-store')
  @Post('webhooks/:secret/activities')
  @HttpCode(200)
  async receive(@Param('secret') secret: string, @Body() body: unknown) {
    this.secret(secret);
    const result = await this.ingestion.ingest(body);
    this.files.schedule();
    return result;
  }
  @Header('Cache-Control', 'no-store')
  @Post('webhooks/:secret/process-files')
  @HttpCode(200)
  process(@Param('secret') secret: string) {
    this.secret(secret);
    return this.files.process(2);
  }
}
