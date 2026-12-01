/** Runs searches outside the event loop. One task at a time per worker. */
import { ALGORITHMS, SearchWorkspace } from '@pathfinding/algorithms';
import { parseGraph } from '@pathfinding/graph';
import { createGrid } from '@pathfinding/grid';

import { pathCoordinates } from './geometry';
import type { RunOutput, SearchTask } from './tasks';

let workspace: SearchWorkspace | undefined;

export default function search(task: SearchTask): RunOutput[] {
  // Parsing only creates views over the shared memory. Nothing of the graph is kept between
  // tasks, so that the main thread alone decides what stays in memory.
  const graph =
    task.type === 'road'
      ? parseGraph(task.buffer, { maxSpeed: task.maxSpeed })
      : createGrid(task.grid);
  if (!workspace || workspace.capacity < graph.n) workspace = new SearchWorkspace(graph.n);

  return task.runs.map(({ algorithm, options }) => {
    const { search: run, isOptimal } = ALGORITHMS[algorithm];
    const result = run(graph, task.source, task.target, options, workspace);
    return {
      result,
      optimal: isOptimal(graph, options),
      ...(task.type === 'road' && {
        coordinates: pathCoordinates(graph, result.path, result.pathEdges),
      }),
    };
  });
}
