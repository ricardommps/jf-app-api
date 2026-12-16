import { Module } from '@nestjs/common';
import { GarminClient } from './garmin.client';
import { GarminConfig } from './garmin.config';
import { GarminController } from './garmin.controller';
import { GarminCrypto } from './garmin.crypto';
import { GarminService } from './garmin.service';

@Module({
  controllers: [GarminController],
  providers: [GarminConfig, GarminCrypto, GarminClient, GarminService],
  exports: [GarminService],
})
export class GarminModule {}
