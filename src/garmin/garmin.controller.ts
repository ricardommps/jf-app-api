import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Request, Response } from 'express';
import { Roles } from '../decorators/roles.decorator';
import { LoginPayload } from '../dtos/loginPayload.dto';
import { UserType } from '../utils/user-type.enum';
import { GarminCallbackDto, GarminNotificationDto } from './dto/garmin.dto';
import { GarminConfig } from './garmin.config';
import { GarminService } from './garmin.service';

type CustomerRequest = Request & { user: LoginPayload };

@Controller('garmin')
export class GarminController {
  constructor(
    private readonly service: GarminService,
    private readonly config: GarminConfig,
  ) {}

  @Post('connect')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.User)
  connect(@Req() request: CustomerRequest) {
    return this.service.connect(request.user.userId);
  }

  @Get('callback')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async callback(@Query() query: GarminCallbackDto, @Res() res: Response) {
    // Set directly as well: @Res bypasses Nest's response mapping.
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const result = await this.service.callback(query);
    if (!result.returnUri) {
      return res.status(result.connected ? 200 : 400).json({
        connected: result.connected,
        ...(result.reason ? { reason: result.reason } : {}),
      });
    }
    const url = new URL(result.returnUri);
    url.searchParams.set('provider', 'garmin');
    url.searchParams.set('connected', String(result.connected));
    if (result.reason) url.searchParams.set('reason', result.reason);
    return res.redirect(302, url.toString());
  }

  @Get('status')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.User)
  status(@Req() request: CustomerRequest) {
    return this.service.status(request.user.userId);
  }

  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.User)
  refresh(@Req() request: CustomerRequest) {
    return this.service.refreshStatus(request.user.userId);
  }

  @Delete('disconnect')
  @Header('Cache-Control', 'no-store')
  @Roles(UserType.User)
  disconnect(@Req() request: CustomerRequest) {
    return this.service.disconnect(request.user.userId);
  }

  @Post('webhooks/:secret')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  notification(
    @Param('secret') secret: string,
    @Body() body: GarminNotificationDto,
  ) {
    // Garmin does not specify a payload signature in the supplied OAuth guide.
    // Register this unguessable, HTTPS-only URL in API Tools. Never publish/log its secret.
    const expected = Buffer.from(this.config.webhookSecret());
    const provided = Buffer.from(secret);
    if (
      expected.length !== provided.length ||
      !timingSafeEqual(expected, provided)
    )
      throw new UnauthorizedException();
    return this.service.notification(body);
  }
}
