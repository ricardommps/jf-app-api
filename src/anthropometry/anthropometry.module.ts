import {
  AnthropometryPublicationNotifications,
  ExistingFirebasePushTransport,
  ANTHROPOMETRY_PUSH_TRANSPORT,
  ANTHROPOMETRY_PUSH_TIMEOUT_MS,
} from '../notification/anthropometry-publication-notifications.service';
import { AnthropometryEvolutionController } from './evolution/evolution.controller';
import { AnthropometryEvolutionService } from './evolution/evolution.service';
import { StudentAnthropometryService } from './student/student.service';
import { StudentAnthropometryController } from './student/student.controller';
import { AdminHistoryService } from './history/admin-history.service';
import { AssessmentPublicationService } from './publication/publication.service';
import { AnthropometryPdfService } from './pdf/pdf.service';
import { AnthropometryPdfRenderer } from './pdf/pdf-renderer.service';
import { Module } from '@nestjs/common';
import { AssessmentFinalizationService } from './finalization/finalization.service';
import { AssessmentDraftService } from './drafts/draft.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomerEntity } from '../entities/customer.entity';
import { CalculationPreviewService } from './preview/calculation-preview.service';
import { CalculationEngineService } from './calculation/calculation-engine.service';
import {
  ANTHROPOMETRY_CALCULATION_METHODS,
  ANTHROPOMETRY_CLOCK,
  CALCULATION_METHODS,
} from './calculation/calculation-methods';
import { AnthropometryController } from './anthropometry.controller';
import { ProtocolCatalogService } from './catalog/protocol-catalog.service';
import {
  ANTHROPOMETRY_PROTOCOL_DEFINITIONS,
  PROTOCOL_DEFINITIONS,
} from './catalog/protocol-definitions';

@Module({
  imports: [TypeOrmModule.forFeature([CustomerEntity])],
  controllers: [
    AnthropometryController,
    StudentAnthropometryController,
    AnthropometryEvolutionController,
  ],
  providers: [
    AnthropometryPublicationNotifications,
    { provide: ANTHROPOMETRY_PUSH_TIMEOUT_MS, useValue: 5000 },
    {
      provide: ANTHROPOMETRY_PUSH_TRANSPORT,
      useClass: ExistingFirebasePushTransport,
    },
    {
      provide: ANTHROPOMETRY_PROTOCOL_DEFINITIONS,
      useValue: PROTOCOL_DEFINITIONS,
    },
    ProtocolCatalogService,
    {
      provide: ANTHROPOMETRY_CALCULATION_METHODS,
      useValue: CALCULATION_METHODS,
    },
    { provide: ANTHROPOMETRY_CLOCK, useValue: () => new Date() },
    CalculationEngineService,
    CalculationPreviewService,
    AssessmentDraftService,
    AssessmentFinalizationService,
    AssessmentPublicationService,
    AdminHistoryService,
    StudentAnthropometryService,
    AnthropometryEvolutionService,
    AnthropometryPdfService,
    AnthropometryPdfRenderer,
  ],
  exports: [ProtocolCatalogService, CalculationEngineService],
})
export class AnthropometryModule {}
