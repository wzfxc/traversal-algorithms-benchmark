/** Test graphs in a temporary directory. */
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPO_ROOT } from '@pathfinding/db';

/**
 * The committed test city twice: as it is, and posing as a `full` graph (whose roads the API
 * must refuse to draw). Plus a broken metadata file, which must be skipped.
 */
export async function testGraphsDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'pathfinding-graphs-'));
  const source = join(REPO_ROOT, 'data', 'graphs', 'kopychyntsi');
  const meta = JSON.parse(await readFile(`${source}.meta.json`, 'utf8')) as object;
  for (const [id, extra] of [
    ['kopychyntsi', {}],
    ['whole', { id: 'whole', kind: 'full', name_uk: 'Усе' }],
  ] as const) {
    await copyFile(`${source}.bin`, join(directory, `${id}.bin`));
    await writeFile(join(directory, `${id}.meta.json`), JSON.stringify({ ...meta, ...extra }));
  }
  await writeFile(join(directory, 'broken.meta.json'), '{}');
  return directory;
}
