import 'reflect-metadata';
import * as Ajv from 'ajv';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { RequestMethod } from '@nestjs/common';
import {
  PATH_METADATA,
  METHOD_METADATA,
  HTTP_CODE_METADATA,
  HEADERS_METADATA,
} from '@nestjs/common/constants';
import { AnthropometryController } from '../../src/anthropometry/anthropometry.controller';
import { StudentAnthropometryController } from '../../src/anthropometry/student/student.controller';
import { AnthropometryEvolutionController } from '../../src/anthropometry/evolution/evolution.controller';
import { ROLES_KEY } from '../../src/decorators/roles.decorator';
import { UserType } from '../../src/utils/user-type.enum';

export const anthropometryContract = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../docs/anthropometry/openapi.json'),
    'utf8',
  ),
);
const validator = new Ajv({
  allErrors: true,
  nullable: true,
  unknownFormats: 'ignore',
});
export function compileContractSchema(schema: any) {
  return validator.compile({
    ...schema,
    components: anthropometryContract.components,
  });
}
export function assertContractSchema(schema: any, body: unknown) {
  const validate = compileContractSchema(schema);
  if (!validate(body))
    throw new Error(
      'OpenAPI response mismatch: ' +
        validator.errorsText(validate.errors, { separator: '; ' }),
    );
}
export function assertResponse(
  path: string,
  method: string,
  response: { status: number; body: unknown },
) {
  const declared =
    anthropometryContract.paths[path]?.[method]?.responses[
      String(response.status)
    ];
  if (!declared)
    throw new Error(
      `Undocumented response ${method} ${path} ${response.status}`,
    );
  const schema = declared.content?.['application/json']?.schema;
  if (!schema)
    throw new Error(`Missing JSON response schema ${method} ${path}`);
  assertContractSchema(schema, response.body);
}
export function controllerOperations() {
  const operations = [];
  for (const controller of [
    AnthropometryController,
    StudentAnthropometryController,
    AnthropometryEvolutionController,
  ]) {
    const prefix = Reflect.getMetadata(PATH_METADATA, controller);
    for (const name of Object.getOwnPropertyNames(controller.prototype)) {
      const handler = controller.prototype[name],
        method = Reflect.getMetadata(METHOD_METADATA, handler);
      if (method === undefined) continue;
      const path = (
        '/' +
        prefix +
        '/' +
        Reflect.getMetadata(PATH_METADATA, handler)
      )
        .replace(/^\/anthropometry/, '')
        .replace(/:([A-Za-z0-9_]+)/g, '{$1}');
      operations.push({
        path,
        method: RequestMethod[method].toLowerCase(),
        status:
          Reflect.getMetadata(HTTP_CODE_METADATA, handler) ??
          (method === RequestMethod.POST ? 201 : 200),
        roles: (
          Reflect.getMetadata(ROLES_KEY, handler) ??
          Reflect.getMetadata(ROLES_KEY, controller) ??
          []
        )
          .map((role) => UserType[role])
          .sort(),
        headers: Reflect.getMetadata(HEADERS_METADATA, handler) ?? [],
      });
    }
  }
  return operations;
}
