import { existsSync, readFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, resolve } from 'path';
import * as ts from 'typescript';

// Compile the production sources explicitly: Jest's compiler options must not
// hide import failures introduced by the deployment compiler's interop mode.
export function compiledRuntime(
  interop: boolean,
  overrides: Record<string, unknown> = {},
) {
  const cache = new Map<string, { exports: any }>();
  function load(filename: string): any {
    if (Object.prototype.hasOwnProperty.call(overrides, filename))
      return overrides[filename];
    if (cache.has(filename)) return cache.get(filename).exports;
    const nativeRequire = createRequire(filename);
    const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2021,
        esModuleInterop: interop,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        resolveJsonModule: true,
      },
    });
    const module = { exports: {} };
    cache.set(filename, module);
    const require = (name: string) => {
      if (Object.prototype.hasOwnProperty.call(overrides, name))
        return overrides[name];
      if (name.startsWith('.')) {
        const target = resolve(dirname(filename), name);
        if (existsSync(`${target}.ts`)) return load(`${target}.ts`);
      }
      return nativeRequire(name);
    };
    new Function(
      'require',
      'module',
      'exports',
      '__dirname',
      '__filename',
      output.outputText,
    )(require, module, module.exports, dirname(filename), filename);
    return module.exports;
  }
  return load;
}
