/** The configuration of a run: a YAML file, command line options, or the file with overrides. */
import { readFile } from 'node:fs/promises';
import type { ParseArgsConfig } from 'node:util';

import { ConfigError } from '@pathfinding/experiments';
import { experimentConfigSchema, type ExperimentConfig } from '@pathfinding/shared';
import { parse } from 'yaml';

export const OPTIONS = {
  config: { type: 'string' },
  name: { type: 'string' },
  graphs: { type: 'string' },
  algorithms: { type: 'string' },
  pairs: { type: 'string' },
  repeats: { type: 'string' },
  seed: { type: 'string' },
  warmup: { type: 'string' },
  metric: { type: 'string' },
  heuristic: { type: 'string' },
  sampling: { type: 'string' },
  'pairs-from': { type: 'string' },
  isolation: { type: 'string' },
  'no-pin': { type: 'boolean' },
  'include-partial': { type: 'boolean' },
  'require-ac': { type: 'boolean' },
  workers: { type: 'string' },
  fresh: { type: 'boolean' },
} as const satisfies ParseArgsConfig['options'];

export type Values = Partial<Record<keyof typeof OPTIONS, string | boolean>>;

type Raw = Record<string, unknown>;

export async function readConfigFile(path: string): Promise<Raw> {
  const content: unknown = parse(await readFile(path, 'utf8'));
  if (!content || typeof content !== 'object') throw new ConfigError(`${path} is empty`);
  return content as Raw;
}

const list = (text: string) =>
  text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/** Options given on the command line replace those of the file. */
export function readOptions(file: Raw, values: Values): ExperimentConfig {
  const config: Raw = { ...file };
  const set = (key: string, value: unknown) => {
    if (value !== undefined) config[key] = value;
  };
  const text = (key: keyof typeof OPTIONS) => values[key] as string | undefined;
  const number = (key: keyof typeof OPTIONS) => {
    const value = text(key);
    return value === undefined ? undefined : Number(value);
  };

  set('name', text('name'));
  set('graphs', text('graphs') && list(text('graphs')!));
  set('algorithms', text('algorithms') && list(text('algorithms')!));
  for (const key of ['pairs', 'repeats', 'seed', 'warmup'] as const) set(key, number(key));
  set('metric', text('metric'));
  set('sampling', text('sampling'));
  set('pairsFrom', text('pairs-from'));
  set('isolation', text('isolation'));
  set('pinPerformanceCores', values['no-pin'] ? false : undefined);
  set('includePartial', values['include-partial']);
  set('requireAcPower', values['require-ac']);

  // In a file an algorithm without options may be written as its name alone.
  if (Array.isArray(config.algorithms)) {
    const heuristic = text('heuristic');
    config.algorithms = config.algorithms.map((entry: unknown) => ({
      ...(typeof entry === 'string' ? { algorithm: entry } : (entry as Raw)),
      ...(heuristic && { heuristic }),
    }));
  }
  config.name ??= 'bench';

  const parsed = experimentConfigSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Invalid configuration:\n${issues.join('\n')}`);
  }
  return parsed.data;
}
