import { readFileSync } from 'fs';
import { resolve } from 'path';
import { runInNewContext } from 'vm';

const launcher = readFileSync(
  resolve(__dirname, '../../../scripts/start.cjs'),
  'utf8',
);

describe('Production startup launcher', () => {
  it.each([
    ['local default', {}, 'true'],
    ['development', { NODE_ENV: 'development' }, 'true'],
    ['Render', { RENDER: 'true' }, undefined],
    ['production', { NODE_ENV: 'production' }, undefined],
    [
      'explicit production suppression',
      { NODE_ENV: 'production', DISABLE_PUSH_NOTIFICATIONS: 'true' },
      'true',
    ],
    [
      'production pushes enabled',
      { NODE_ENV: 'production', DISABLE_PUSH_NOTIFICATIONS: 'false' },
      'false',
    ],
  ])(
    '%s loads the compiled API and preserves the appropriate push policy',
    (_name, values, disabled) => {
      const env = { ...values };
      const require = jest.fn();
      runInNewContext(launcher, { process: { env }, require });
      expect(require).toHaveBeenCalledTimes(1);
      expect(require).toHaveBeenCalledWith('../dist/src/main.js');
      expect(env['DISABLE_PUSH_NOTIFICATIONS']).toBe(disabled);
    },
  );
});
