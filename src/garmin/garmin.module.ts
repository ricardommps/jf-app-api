import { FinishedModule } from '../finished/finished.module';
import { GarminActivityConsent } from './activities/garmin-activity-consent';
import { GarminActivitiesController } from './activities/garmin-activities.controller';
import { GarminActivitiesService } from './activities/garmin-activities.service';
import { GarminActivityFiles } from './activities/garmin-files.service';
import { GarminActivityIngestion } from './activities/garmin-ingestion.service';
import { GarminFitDecoder } from './activities/garmin-fit.decoder';
import { Module } from '@nestjs/common';
import { GarminClient } from './garmin.client';
import { GarminConfig } from './garmin.config';
import { GarminController } from './garmin.controller';
import { GarminCrypto } from './garmin.crypto';
import { GarminService } from './garmin.service';

@Module({
  imports: [FinishedModule],
  controllers: [GarminController, GarminActivitiesController],
  providers: [
    GarminConfig,
    GarminCrypto,
    GarminClient,
    GarminService,
    GarminActivitiesService,
    GarminActivityFiles,
    GarminActivityIngestion,
    GarminFitDecoder,
    GarminActivityConsent,
  ],
  exports: [GarminService],
})
export class GarminModule {}
