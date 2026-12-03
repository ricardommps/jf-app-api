import {
  anthropometryContract as contract,
  assertContractSchema,
  compileContractSchema,
  controllerOperations,
} from '../../../test/anthropometry/openapi-contract';
import { EVOLUTION_METRICS } from '../evolution/evolution.dto';
import { PROTOCOL_DEFINITIONS } from '../catalog/protocol-definitions';
import { CALCULATION_METHODS } from '../calculation/calculation-methods';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('Anthropometry executable OpenAPI contract', () => {
  it('documents exactly every real controller route, success status, role and declared cache header', () => {
    const declared = Object.entries(contract.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, op]: [string, any]) => ({
        path,
        method,
        op,
      })),
    );
    const real = controllerOperations();
    expect(real.map((v) => v.method + ' ' + v.path).sort()).toEqual(
      declared.map((v) => v.method + ' ' + v.path).sort(),
    );
    for (const route of real) {
      const op = contract.paths[route.path][route.method];
      expect(op['x-implementation-status']).toBe('implemented');
      expect(op.responses[String(route.status)]).toBeDefined();
      expect(op['x-roles'].slice().sort()).toEqual(route.roles);
      const cache =
        op.responses[String(route.status)].headers?.['Cache-Control'];
      if (cache)
        expect(route.headers).toContainEqual({
          name: 'Cache-Control',
          value: cache.schema.enum?.[0] ?? cache.example ?? expect.any(String),
        });
      expect(
        (op.parameters ?? [])
          .filter((p) => p.in === 'path')
          .map((p) => p.name)
          .sort(),
      ).toEqual(
        [...route.path.matchAll(/\{([^}]+)\}/g)].map((v) => v[1]).sort(),
      );
    }
    const ids = declared.map((v) => v.op.operationId);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('resolves all schema refs and validates every documented request/response JSON example', () => {
    for (const name of Object.keys(contract.components.schemas))
      compileContractSchema({ $ref: '#/components/schemas/' + name });
    for (const methods of Object.values(contract.paths) as any[])
      for (const op of Object.values(methods) as any[]) {
        const contents = [
          op.requestBody?.content,
          ...Object.values(op.responses).map((r: any) => r.content),
        ].filter(Boolean);
        for (const content of contents)
          for (const media of Object.values(content) as any[]) {
            if (media.example !== undefined)
              assertContractSchema(media.schema, media.example);
            for (const ex of Object.values(media.examples ?? {}) as any[])
              if (ex.value !== undefined)
                assertContractSchema(media.schema, ex.value);
          }
      }
  });
  it('matches the metric allowlist and preserves the scientific release gate independently of lifecycle fixtures', () => {
    expect([...contract.components.schemas.Metric.enum].sort()).toEqual(
      [...EVOLUTION_METRICS].sort(),
    );
    const evidence = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../../docs/anthropometry/protocol-evidence.json',
        ),
        'utf8',
      ),
    );
    expect(evidence.researchOnly).toBe(true);
    expect(PROTOCOL_DEFINITIONS).toHaveLength(8);
    for (const p of PROTOCOL_DEFINITIONS) {
      for (const v of p.variants) {
        if (p.version === 'pending-v1') {
          expect(p.active).toBe(false);
          expect(v.validationStatus).toBe('pending');
          expect(v.rules).toBeNull();
        } else {
          expect(v.validationStatus).toBe('approved');
          expect(v.approval.approvedBy).toContain('Joana');
          expect(
            CALCULATION_METHODS.density.some(
              (m) => m.version === v.rules.methodVersion,
            ),
          ).toBe(true);
        }
      }
    }
    expect(CALCULATION_METHODS.density).toHaveLength(8);
    expect(CALCULATION_METHODS.conversion).toHaveLength(1);
  });
});
