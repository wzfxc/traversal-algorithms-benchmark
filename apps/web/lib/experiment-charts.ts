/** What the dashboard of an experiment draws: pure functions from results to chart options. */
import {
  ALGORITHM_COLORS,
  parseGridId,
  uk,
  variantLabel,
  type AlgorithmId,
  type Experiment,
  type ExperimentRun,
  type Metric,
  type RankRow,
  type SummaryRow,
  type Variant,
} from '@pathfinding/shared';
import type { EChartsOption } from 'echarts';

import { defaultQuery, encodeQuery } from './map-state';

export type Measure = 'timeMs' | 'expanded';

export interface ChartTheme {
  text: string;
  muted: string;
  grid: string;
  surface: string;
}

export const THEMES: Readonly<Record<'light' | 'dark', ChartTheme>> = {
  light: { text: '#18181b', muted: '#62626a', grid: '#e4e4e7', surface: '#ffffff' },
  dark: { text: '#f4f4f5', muted: '#a1a1aa', grid: '#3f3f46', surface: '#18181b' },
};

type VariantFields = Pick<Variant, 'algorithm' | 'heuristic' | 'weight' | 'landmarks'>;

export const variantKey = (v: VariantFields): string =>
  [v.algorithm, v.heuristic ?? '', v.weight ?? '', v.landmarks ?? ''].join('|');

/** One marker per algorithm, different within a family (see ALGORITHM_COLORS). */
const SYMBOLS: Readonly<Record<AlgorithmId, string>> = {
  dijkstra: 'circle',
  bidijkstra: 'diamond',
  astar: 'circle',
  wastar: 'triangle',
  biastar: 'diamond',
  greedy: 'rect',
  jps: 'roundRect',
  alt: 'rect',
  bfs: 'circle',
  dfs: 'triangle',
};
const DASHES = ['solid', 'dashed', 'dotted', 'dashed'] as const;

export interface Series {
  key: string;
  label: string;
  variant: VariantFields;
  color: string;
  /** Variants of one algorithm share its color and marker and differ in their line. */
  symbol: string;
  dash: (typeof DASHES)[number];
}

/** The variants of an experiment in the order of its configuration. */
export function seriesOf(experiment: Experiment): Series[] {
  const used = new Map<string, number>();
  return experiment.config.algorithms.map((variant) => {
    const index = used.get(variant.algorithm) ?? 0;
    used.set(variant.algorithm, index + 1);
    return {
      key: variantKey(variant),
      label: variantLabel(variant),
      variant,
      color: ALGORITHM_COLORS[variant.algorithm],
      symbol: SYMBOLS[variant.algorithm],
      dash: DASHES[index % DASHES.length]!,
    };
  });
}

/** `digits` significant figures; from a thousand on, whole numbers. */
export const formatNumber = (value: number, digits = 3): string =>
  value.toLocaleString(
    'uk-UA',
    Math.abs(value) < 1000 ? { maximumSignificantDigits: digits } : { maximumFractionDigits: 0 },
  );

function base(theme: ChartTheme): EChartsOption {
  return {
    animation: false,
    textStyle: { color: theme.text, fontFamily: 'system-ui, sans-serif' },
    grid: { left: 70, right: 24, top: 44, bottom: 48 },
    legend: { top: 4, textStyle: { color: theme.text } },
    tooltip: {
      backgroundColor: theme.surface,
      borderColor: theme.grid,
      textStyle: { color: theme.text },
    },
  };
}

function axis(theme: ChartTheme, name: string, vertical: boolean) {
  return {
    name,
    nameLocation: 'middle' as const,
    nameGap: vertical ? 52 : 28,
    nameTextStyle: { color: theme.muted },
    axisLabel: { color: theme.muted, formatter: (value: number) => formatNumber(value) },
    axisLine: { lineStyle: { color: theme.grid } },
    splitLine: { lineStyle: { color: theme.grid } },
  };
}

const measureName = (measure: Measure): string => uk.experiments.measures[measure];

/** One box per variant: p25, median and p75, whiskers at p5 and p95; logarithmic. */
export function boxOption(
  series: Series[],
  rows: SummaryRow[],
  measure: Measure,
  theme: ChartTheme,
): EChartsOption {
  const shown = series.flatMap((s) => {
    const row = rows.find((r) => variantKey(r) === s.key);
    if (!row) return [];
    // These two ignore the weights: their time is never shown without the price of their paths.
    const blind = measure === 'timeMs' && ['bfs', 'dfs'].includes(s.variant.algorithm);
    const ratio = blind ? row.suboptimality?.mean : undefined;
    const name =
      ratio === undefined
        ? s.label
        : `${s.label}\n${uk.experiments.pathRatio}${formatNumber(ratio)}`;
    return [{ ...s, name, d: row[measure] }];
  });
  // Many names do not fit side by side: they are slanted then.
  const slanted = shown.length > 5;
  return {
    ...base(theme),
    legend: undefined,
    grid: { left: 70, right: 16, top: 16, bottom: slanted ? 104 : 56 },
    xAxis: {
      type: 'category',
      data: shown.map((s) => s.name),
      axisLabel: slanted
        ? { color: theme.text, interval: 0, rotate: 40 }
        : { color: theme.text, interval: 0, width: 90, overflow: 'break' },
      axisLine: { lineStyle: { color: theme.grid } },
    },
    yAxis: { type: 'log', ...axis(theme, measureName(measure), true) },
    tooltip: {
      ...(base(theme).tooltip as object),
      formatter: (params: unknown) => {
        const { dataIndex } = params as { dataIndex: number };
        const { label, d } = shown[dataIndex]!;
        const lines = (['p95', 'p75', 'median', 'p25', 'p5'] as const).map(
          (q) => `${uk.experiments.quantiles[q]}: <b>${formatNumber(d[q])}</b>`,
        );
        return [label, ...lines].join('<br>');
      },
    },
    series: [
      {
        type: 'boxplot',
        boxWidth: [12, 40],
        data: shown.map(({ d, color }) => ({
          value: [d.p5, d.p25, d.median, d.p75, d.p95],
          itemStyle: { color: `${color}55`, borderColor: color, borderWidth: 2 },
        })),
      },
    ],
  };
}

function lines(series: Series[], points: (s: Series) => [number, number][]) {
  return series.map((s) => ({
    type: 'line' as const,
    name: s.label,
    data: points(s),
    symbol: s.symbol,
    symbolSize: 8,
    color: s.color,
    lineStyle: { width: 2, type: s.dash },
  }));
}

/** Medians against the size of the graph, both axes logarithmic. */
export function scaleOption(
  series: Series[],
  rows: SummaryRow[],
  nodes: ReadonlyMap<string, number>,
  measure: Measure,
  theme: ChartTheme,
): EChartsOption {
  return {
    ...base(theme),
    xAxis: { type: 'log', ...axis(theme, uk.experiments.graphSize, false) },
    yAxis: { type: 'log', ...axis(theme, measureName(measure), true) },
    series: lines(series, (s) =>
      rows
        .filter((r) => variantKey(r) === s.key)
        .map((r): [number, number] => [nodes.get(r.graphId)!, r[measure].median])
        .sort((a, b) => a[0] - b[0]),
    ),
  };
}

/** Medians against the share of walls of random grids (E8). */
export function densityOption(
  series: Series[],
  rows: SummaryRow[],
  measure: Measure | 'scanned',
  theme: ChartTheme,
): EChartsOption {
  const value = (r: SummaryRow) => (measure === 'scanned' ? r.scanned : r[measure].median);
  const name = measure === 'scanned' ? uk.experiments.table.scanned : measureName(measure);
  return {
    ...base(theme),
    xAxis: { type: 'value', scale: true, ...axis(theme, uk.experiments.density, false) },
    yAxis: { type: 'log', ...axis(theme, name, true) },
    series: lines(series, (s) =>
      rows
        .flatMap((r): [number, number][] => {
          const grid = parseGridId(r.graphId);
          return variantKey(r) === s.key && grid?.type === 'random'
            ? [[grid.density, value(r)]]
            : [];
        })
        .sort((a, b) => a[0] - b[0]),
    ),
  };
}

/** A median of fewer pairs than this says too little to be drawn. */
export const MIN_RANK_PAIRS = 10;

/** Medians against the Dijkstra rank of the target. */
export function rankOption(
  series: Series[],
  ranks: RankRow[],
  measure: Measure,
  theme: ChartTheme,
): EChartsOption {
  return {
    ...base(theme),
    xAxis: {
      type: 'log',
      logBase: 2,
      min: 'dataMin',
      max: 'dataMax',
      ...axis(theme, uk.experiments.dijkstraRank, false),
    },
    yAxis: { type: 'log', ...axis(theme, measureName(measure), true) },
    series: lines(series, (s) =>
      ranks
        .filter((r) => variantKey(r) === s.key && r.count >= MIN_RANK_PAIRS)
        .map((r): [number, number] => [r.rank, r[measure]])
        .sort((a, b) => a[0] - b[0]),
    ),
  };
}

export interface ScatterPoint {
  value: [number, number];
  run: ExperimentRun;
}

/** Every run: its time against how far from the optimum its path is. */
export function scatterOption(
  series: Series[],
  runs: ExperimentRun[],
  theme: ChartTheme,
): EChartsOption {
  return {
    ...base(theme),
    xAxis: { type: 'log', ...axis(theme, measureName('timeMs'), false) },
    yAxis: { type: 'log', ...axis(theme, uk.experiments.suboptimality, true) },
    tooltip: {
      ...(base(theme).tooltip as object),
      formatter: (params: unknown) => {
        const { seriesName, data } = params as { seriesName: string; data: ScatterPoint };
        return [
          seriesName,
          `${measureName('timeMs')}: <b>${formatNumber(data.value[0])}</b>`,
          `${uk.experiments.suboptimality}: <b>${formatNumber(data.value[1], 4)}</b>`,
          uk.experiments.openPair,
        ].join('<br>');
      },
    },
    series: series.map((s) => ({
      type: 'scatter' as const,
      name: s.label,
      symbol: s.symbol,
      symbolSize: 6,
      color: s.color,
      itemStyle: { opacity: 0.6 },
      data: runs
        .filter((run) => variantKey(run) === s.key && run.suboptimality !== null)
        .map((run): ScatterPoint => ({ value: [run.timeMs, run.suboptimality!], run })),
    })),
  };
}

/** `/compare` on the pair of a run: its algorithm next to an optimal one. */
export function compareHref(run: ExperimentRun, metric: Metric): string {
  const other = run.algorithm === 'dijkstra' ? 'astar' : 'dijkstra';
  const grid = parseGridId(run.graphId);
  if (grid) {
    // The grid page generates the same field from the same generator and seed.
    const params = new URLSearchParams({
      w: String(grid.width),
      h: String(grid.height),
      gen: grid.type === 'maze' ? `maze:${grid.seed}` : `random:${grid.density / 100}:${grid.seed}`,
      s: String(run.source),
      g: String(run.target),
      a: `${other}.${run.algorithm}`,
      d: '1',
    });
    return `/grid?${params}`;
  }
  const query = encodeQuery({
    ...defaultQuery('compare'),
    graphId: run.graphId,
    source: run.source,
    target: run.target,
    algorithms: [other, run.algorithm],
    metric,
    heuristic:
      run.heuristic === 'equirectangular' || run.heuristic === 'zero' ? run.heuristic : 'auto',
    ...(run.weight !== undefined && { weight: run.weight }),
  });
  return `/compare?${query}`;
}
