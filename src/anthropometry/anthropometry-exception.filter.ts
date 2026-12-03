import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Response } from 'express';

interface FieldError {
  field: string;
  code: string;
  message: string;
}
interface ExceptionBody {
  code?: string;
  message?: string | string[];
  errors?: FieldError[];
}

// Controller-local contract: does not alter errors from existing application modules.
@Catch(HttpException)
export class AnthropometryExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const statusCode = exception.getStatus();
    const response = exception.getResponse();
    const body: ExceptionBody =
      typeof response === 'string' ? { message: response } : response;
    const validationMessages = Array.isArray(body.message) ? body.message : [];
    const fieldErrors = validationMessages.map((message) => {
      // Nest prefixes nested whitelist errors: "perimetry.property fake should not exist".
      const unknownProperty = message.match(
        /^([\w.]*?)property (\S+) should not exist$/,
      );
      return {
        field: unknownProperty
          ? unknownProperty[1] + unknownProperty[2]
          : message.split(' ')[0],
        code: unknownProperty ? 'UNKNOWN_FIELD' : 'INVALID_VALUE',
        message,
      };
    });
    const defaults: Record<number, { code: string; message: string }> = {
      400: {
        code: 'VALIDATION_ERROR',
        message: 'Confira os campos informados.',
      },
      403: { code: 'ACCESS_DENIED', message: 'Acesso não autorizado.' },
      404: { code: 'NOT_FOUND', message: 'Recurso não encontrado.' },
      409: {
        code: 'INVALID_STATE',
        message: 'Esta ação não está disponível para a avaliação.',
      },
      422: {
        code: 'CALCULATION_INVALID',
        message: 'Revise os dados da avaliação.',
      },
    };
    const fallback = defaults[statusCode] ?? {
      code: 'REQUEST_ERROR',
      message: 'Não foi possível concluir a solicitação.',
    };
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(statusCode)
      .json({
        statusCode,
        code: body.code ?? fallback.code,
        message:
          body.code && typeof body.message === 'string'
            ? body.message
            : fallback.message,
        errors: body.errors ?? fieldErrors,
        requestId: randomUUID(),
      });
  }
}
