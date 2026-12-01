// Run the Python pipeline from its virtual environment: `pnpm data:build --graph chernivtsi`.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pipeline = new URL('../data-pipeline/', import.meta.url);
const python = fileURLToPath(
  new URL(process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python', pipeline),
);

if (!existsSync(python)) {
  console.error('No virtual environment in data-pipeline/.venv: see README.md');
  process.exit(1);
}

const script = fileURLToPath(new URL('build_graphs.py', pipeline));
const { status } = spawnSync(python, [script, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, PYTHONUTF8: '1' },
});
process.exit(status ?? 1);
