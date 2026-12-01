/** Runs searches outside the event loop. One task at a time per worker. */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { ALGORITHMS, SearchWorkspace } from '@pathfinding/algorithms';
import { buildLandmarks } from '@pathfinding/algorithms/node';
import { parseGraph } from '@pathfinding/graph';
import { createGrid } from '@pathfinding/grid';

import { pathCoordinates } from './geometry';
import type { PreprocessTask, RunOutput, SearchTask } from './tasks';

/** The garbage collector of this thread, without starting Node with a flag. */
function collector(): () => void {
  setFlagsFromString('--expose-gc');
  return runInNewContext('gc') as () => void;
}

export function createSearch(collect: () => void): (task: SearchTask) => RunOutput[] {
  let workspace: SearchWorkspace | undefined;
  /** The road graph of the previous task: this thread may still reference its memory. */
  let held: string | undefined;

  return (task) => {
    // A shared buffer is freed only when every thread has let go of it, and this thread does so
    // when it collects garbage, which its small tasks do not trigger by themselves. So collect
    // whenever the graph changes. An idle worker still keeps the last graph it served.
    const key =
      task.type === 'road'
        ? [task.graphKey, ...Object.values(task.landmarks ?? {}).map((l) => l.key)].join()
        : undefined;
    if (held !== undefined && held !== key) collect();
    held = key;

    // Parsing only creates views over the shared memory. Nothing of the graph is kept between
    // tasks, so that the main thread alone decides what stays in memory.
    const graph =
      task.type === 'road'
        ? parseGraph(task.buffer, { maxSpeed: task.maxSpeed })
        : createGrid(task.grid);
    if (!workspace || workspace.capacity < graph.n) workspace = new SearchWorkspace(graph.n);

    return task.runs.map(({ algorithm, options }) => {
      const { search: run, isOptimal } = ALGORITHMS[algorithm];
      const landmarks =
        task.type === 'road' && algorithm === 'alt'
          ? task.landmarks?.[options.metric]?.data
          : undefined;
      const result = run(graph, task.source, task.target, { ...options, landmarks }, workspace!);
      return {
        result,
        optimal: isOptimal(graph, options),
        ...(task.type === 'road' && {
          coordinates: pathCoordinates(graph, result.path, result.pathEdges),
        }),
      };
    });
  };
}

const search = createSearch(collector());

export default function work(task: SearchTask | PreprocessTask): RunOutput[] | Promise<unknown> {
  if (task.type !== 'preprocess') return search(task);
  const graph = parseGraph(task.buffer, { maxSpeed: task.maxSpeed });
  // Only the file is the result: the main thread reads it into memory it manages.
  return buildLandmarks(graph, task.request).then(() => undefined);
}
