import { ALGORITHM_COLORS, type Experiment, type ExperimentRun } from '@pathfinding/shared';
import { describe, expect, it } from 'vitest';

import {
  boxOption,
  compareHref,
  densityOption,
  rankOption,
  scaleOption,
  scatterOption,
  seriesOf,
  THEMES,
  variantKey,
} from '../lib/experiment-charts';
import { decodeQuery } from '../lib/map-state';
import { DEFAULT_PAGE } from '../lib/store';
import { decodeState } from '../lib/url-state';

const experiment = {
  config: {
    algorithms: [
      { algorithm: 'dijkstra' },
      { algorithm: 'astar', heuristic: 'haversine' },
      { algorithm: 'astar', heuristic: 'equirectangular' },
    ],
  },
} as Experiment;

const run: ExperimentRun = {
  graphId: 'lviv',
  algorithm: 'astar',
  heuristic: 'equirectangular',
  seq: 3,
  source: 11,
  target: 22,
  crowDistanceM: 1000,
  dijkstraRank: 500,
  optimalCost: 1200,
  timeMs: 2.5,
  expanded: 300,
  cost: 1203,
  suboptimality: 1.0025,
  found: true,
};

const row = (graphId: string, median: number) => {
  const d = { min: 1, p5: 2, p25: 3, median, p75: 5, p95: 6, max: 7, mean: 4, ci95: 0 };
  return {
    graphId,
    algorithm: 'dijkstra' as const,
    count: 1,
    found: 1,
    optimalShare: 1,
    timeMs: d,
    expanded: d,
    scanned: 5,
    suboptimality: null,
    nsPerExpanded: 100,
  };
};

describe('experiment charts', () => {
  const series = seriesOf(experiment);

  it('keep the color of an algorithm and tell its variants apart', () => {
    expect(series.map((s) => s.color)).toEqual([
      ALGORITHM_COLORS.dijkstra,
      ALGORITHM_COLORS.astar,
      ALGORITHM_COLORS.astar,
    ]);
    expect(series[1]!.label).toBe('A*');
    expect(series[2]!.label).toBe('A* (equirectangular)');
    expect(series[1]!.symbol).toBe(series[2]!.symbol);
    expect(series[1]!.dash).not.toBe(series[2]!.dash);
  });

  it('draw only the variants with results, in the order of the configuration', () => {
    const option = boxOption(series, [row('lviv', 4)], 'timeMs', THEMES.light) as {
      xAxis: { data: string[] };
      series: [{ data: { value: number[] }[] }];
    };
    expect(option.xAxis.data).toEqual(['Dijkstra']);
    expect(option.series[0].data[0]!.value).toEqual([2, 3, 4, 5, 6]);
  });

  it('never show the time of BFS without the price of its paths', () => {
    const blind = seriesOf({ config: { algorithms: [{ algorithm: 'bfs' }] } } as Experiment);
    const rows = [
      {
        ...row('lviv', 4),
        algorithm: 'bfs' as const,
        suboptimality: { mean: 1.25, median: 1.2, max: 2 },
      },
    ];
    const labels = (measure: 'timeMs' | 'expanded') =>
      (boxOption(blind, rows, measure, THEMES.light) as { xAxis: { data: string[] } }).xAxis.data;
    expect(labels('timeMs')).toEqual(['BFS\nшлях ×1,25']);
    expect(labels('expanded')).toEqual(['BFS']);
  });

  it('order the points of the scale chart by graph size', () => {
    const nodes = new Map([
      ['big', 900],
      ['small', 100],
    ]);
    const option = scaleOption(
      series,
      [row('big', 9), row('small', 1)],
      nodes,
      'timeMs',
      THEMES.dark,
    ) as { series: { data: [number, number][] }[] };
    expect(option.series[0]!.data).toEqual([
      [100, 1],
      [900, 9],
    ]);
  });

  it('leave out the rank groups with too few pairs', () => {
    const group = (rank: number, count: number) => {
      return {
        graphId: 'lviv',
        algorithm: 'dijkstra' as const,
        rank,
        count,
        timeMs: 1,
        expanded: 2,
      };
    };
    const option = rankOption(series, [group(64, 3), group(128, 40)], 'expanded', THEMES.light) as {
      series: { data: [number, number][] }[];
    };
    expect(option.series[0]!.data).toEqual([[128, 2]]);
  });

  it('put each run into the series of its variant', () => {
    const option = scatterOption(series, [run], THEMES.light) as {
      series: { data: unknown[] }[];
    };
    expect(option.series.map((s) => s.data.length)).toEqual([0, 0, 1]);
    expect(variantKey(run)).toBe(series[2]!.key);
  });

  it('link a run on a grid to the grid page that generates the same field', () => {
    const graphId = 'grid-random-64x48-d20-s7';
    const [path, search] = compareHref({ ...run, graphId, algorithm: 'jps' }, 'length').split('?');
    expect(path).toBe('/grid');
    const page = decodeState(search!, DEFAULT_PAGE);
    expect([page.grid.width, page.grid.height, page.grid.source]).toEqual([
      64,
      48,
      { type: 'random', density: 0.2, seed: 7 },
    ]);
    expect([page.grid.start, page.grid.goal, page.algorithms]).toEqual([
      11,
      22,
      ['dijkstra', 'jps'],
    ]);
  });

  it('draw random grids against their density, leaving mazes out', () => {
    const rows = [
      row('grid-random-9x9-d30-s1', 3),
      row('grid-maze-9x9-s1', 9),
      row('grid-random-9x9-d10-s1', 1),
    ];
    const option = densityOption(series, rows, 'timeMs', THEMES.light) as {
      series: { data: [number, number][] }[];
    };
    expect(option.series[0]!.data).toEqual([
      [10, 1],
      [30, 3],
    ]);
  });

  it('link a run to the comparison page with the same pair and options', () => {
    const [path, search] = compareHref(run, 'time').split('?');
    expect(path).toBe('/compare');
    expect(decodeQuery(search!, 'compare')).toMatchObject({
      graphId: 'lviv',
      source: 11,
      target: 22,
      metric: 'time',
      heuristic: 'equirectangular',
      algorithms: ['dijkstra', 'astar'],
    });
    const dijkstra = compareHref({ ...run, algorithm: 'dijkstra' }, 'length').split('?')[1]!;
    expect(decodeQuery(dijkstra, 'compare').algorithms).toEqual(['astar', 'dijkstra']);
  });
});
