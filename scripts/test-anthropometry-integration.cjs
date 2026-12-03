const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const connection = process.env.ANTHROPOMETRY_TEST_DATABASE_URL;
let valid = false;
try {
  const parsed = connection ? new URL(connection) : null;
  valid =
    !!parsed &&
    ['postgres:', 'postgresql:'].includes(parsed.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
} catch {}
if (!valid) {
  console.error(
    'Informe ANTHROPOMETRY_TEST_DATABASE_URL para um PostgreSQL local descartável. Integração não executada.',
  );
  process.exit(1);
}
const result = spawnSync(
  process.execPath,
  [
    require.resolve('jest/bin/jest'),
    'src/anthropometry',
    '--runInBand',
    ...process.argv.slice(2),
  ],
  {
    cwd: resolve(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: 'inherit',
  },
);
if (result.error) {
  console.error('Não foi possível iniciar os testes.');
  process.exit(1);
}
process.exit(result.status ?? 1);
