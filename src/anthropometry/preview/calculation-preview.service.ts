import { calculationFields } from '../drafts/draft-response';
import { ProtocolCatalogService } from '../catalog/protocol-catalog.service';
import {
  protocolSelection,
  enforceProtocolSelection,
} from '../catalog/protocol-selection';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CustomerEntity } from '../../entities/customer.entity';
import { CalculationEngineService } from '../calculation/calculation-engine.service';
import { presentCalculation } from '../calculation/calculation-presentation';
import {
  CalculationIssue,
  CalculationResults,
} from '../calculation/calculation.types';
import {
  CalculationPreviewDto,
  PreviewProtocolDto,
} from './calculation-preview.dto';

export interface CalculationPreviewResponse {
  ageYears: number | null;
  protocol: PreviewProtocolDto | null;
  canFinalize: boolean;
  results: CalculationResults;
  issues: CalculationIssue[];
  missingFields: string[];
  selection: Awaited<ReturnType<typeof protocolSelection>>;
  alternatives: {
    protocol: PreviewProtocolDto;
    canFinalize: boolean;
    results: CalculationResults;
    issues: CalculationIssue[];
    missingFields: string[];
  }[];
}

@Injectable()
export class CalculationPreviewService {
  constructor(
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    private readonly engine: CalculationEngineService,
    private readonly catalog: ProtocolCatalogService,
  ) {}

  async preview(
    input: CalculationPreviewDto,
    evaluatorId: number,
  ): Promise<CalculationPreviewResponse> {
    if (
      !Number.isSafeInteger(evaluatorId) ||
      evaluatorId <= 0 ||
      evaluatorId > 2147483647
    )
      throw new ForbiddenException({
        code: 'ACCESS_DENIED',
        message: 'Acesso não autorizado.',
      });
    // Scope the existence check itself; never fetch another professional's student first.
    const allowed = await this.customers.existsBy({
      id: input.customerId,
      userId: evaluatorId,
    });
    if (!allowed)
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Aluno não encontrado.',
      });
    this.engine.calculate(calculationFields(input));
    const selection = await protocolSelection(
      this.customers.manager,
      this.catalog,
      input.customerId,
      input,
    );
    enforceProtocolSelection(selection, input);
    const selected =
      input.protocol ??
      (!selection.selectionRequired ? selection.preferredProtocol : null);
    // Map only calculation inputs; never pass client results, notes, IDs or persisted entities.
    const calculated = presentCalculation(
      this.engine.calculate({
        assessmentDate: input.assessmentDate,
        birthDate: input.birthDate,
        equationSex: input.equationSex,
        weightKg: input.weightKg,
        heightCm: input.heightCm,
        protocol: selected,
        ...(input.perimetry !== undefined
          ? { perimetry: input.perimetry }
          : {}),
        ...(input.skinfolds !== undefined
          ? { skinfolds: input.skinfolds }
          : {}),
      }),
    );
    const alternatives =
      selection.selectionRequired && !selected
        ? this.catalog.list().items.map((definition) => {
            const protocol = {
              code: definition.code,
              version: definition.version,
            };
            const output = presentCalculation(
              this.engine.calculate({ ...calculationFields(input), protocol }),
            );
            return {
              protocol,
              canFinalize: output.canFinalize,
              results: output.results,
              issues: output.issues,
              missingFields: output.missingFields,
            };
          })
        : [];
    return {
      selection,
      alternatives,
      ageYears: calculated.ageYears,
      protocol: selected
        ? { code: selected.code, version: selected.version }
        : null,
      canFinalize: calculated.canFinalize,
      results: calculated.results,
      issues: calculated.issues,
      missingFields: calculated.missingFields,
    };
  }
}
