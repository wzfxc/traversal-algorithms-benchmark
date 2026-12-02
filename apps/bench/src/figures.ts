/**
 * `pnpm figures`: the tables and charts of the thesis for E1-E8, from the database.
 *
 *     pnpm figures                       # the newest complete run of each experiment
 *     pnpm figures --only E1,E2          # some of them
 *     pnpm figures --experiment 67       # a given experiment (any name)
 *     pnpm figures --out docs/thesis-figures
 *
 * Per experiment (a folder): `conditions.md`, `summary.csv` and `summary.md` (the tables), and the
 * charts as SVG and PNG in the light theme with a large font, each signed in Ukrainian with the
 * conditions of the measurement and the 7 % significance threshold. Charts are the very ones of
 * the page `/experiments/[id]` (`apps/web/lib/experiment-charts.ts`). The script only reads
 * the database: it measures nothing.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import {
  createDatabase,
  experimentRuns,
  experimentSummary,
  listExperiments,
  loadRootEnv,
  REPO_ROOT,
  type Database,
} from '@pathfinding/db';
import { readGraphMetas } from '@pathfinding/graph/node';
import {
  uk,
  type Experiment,
  type ExperimentRun,
  type ExperimentSummary,
} from '@pathfinding/shared';
import { Resvg } from '@resvg/resvg-js';
import * as echarts from 'echarts';

import {
  boxOption,
  densityOption,
  formatNumber,
  rankOption,
  scaleOption,
  scatterOption,
  seriesOf,
  THEMES,
  type Measure,
  type Series,
} from '../../web/lib/experiment-charts';
import {
  breakEven,
  conditionsLine,
  conditionsMarkdown,
  latestSeries,
  summaryCsvRows,
  summaryTable,
  toCsv,
  toMarkdown,
} from './figures-format';

const NAMES = ['E1', 'E2', 'E3', 'E4-length', 'E4-time', 'E5', 'E6', 'E7', 'E8'];
const SIZE = { width: 1280, height: 780 };
/** More graphs than this: box plots only for the smallest, the middle and the largest. */
const MAX_BOX_GRAPHS = 6;
const FONT = 'Arial, sans-serif';

/** What happened to particular runs, added to their `conditions.md`. */
const RUN_NOTES: Record<number, string[]> = {
  // The final E6.
  78: [
    'Прогін виконано у два заходи. Перший зупинився на старті з помилкою (дочірній процес зник до прив’язки до ядер) і не зберіг жодної пари; усі пари виміряні в другому (сеанс 2).',
    'Передобчислення ALT: використано найновішу серію (02.12.2026, 23:24–23:28). Старіші серії в базі не використовуються: серію 20:44 виміряно під навантаженням (відкриті інші програми), і для частини графів вона повільніша до 54 %; серія з фінального прогону (21:35) відрізняється від найновішої не більше ніж на 11 %.',
    '**Увага, часи під питанням:** на тих самих парах (розкриті вершини збігаються) медіанний час A* і ALT (16) тут більший, ніж в E2 (№73): `kyiv` на 10 %, `kyiv-oblast` на 18–19 %, `ukraine` на 34–49 %, тобто понад поріг значущості. Причину не з’ясовано.',
  ],
};

type Option = echarts.EChartsOption;

/** The chart of the page, made fit for print: a large font, a title and the conditions below. */
function forPrint(option: Option, title: string, conditions: string): Option {
  const light = THEMES.light;
  const axes = (axis: unknown, gap: number) =>
    [axis].flat().map((a) => ({
      ...(a as object),
      nameGap: gap,
      nameTextStyle: { color: light.muted, fontSize: 18 },
      axisLabel: { ...(a as { axisLabel?: object }).axisLabel, fontSize: 16 },
    }));
  const grid = option.grid as { bottom?: number } | undefined;
  return {
    ...option,
    backgroundColor: light.surface,
    textStyle: { color: light.text, fontFamily: FONT, fontSize: 16 },
    legend: {
      ...(option.legend as object),
      top: 8,
      textStyle: { color: light.text, fontSize: 17 },
    },
    grid: { ...grid, left: 120, right: 40, top: 76, bottom: (grid?.bottom ?? 48) + 150 },
    xAxis: axes(option.xAxis, 44),
    yAxis: axes(option.yAxis, 82),
    title: {
      text: title,
      subtext: conditions,
      left: 'center',
      bottom: 6,
      itemGap: 8,
      textStyle: { fontSize: 22, fontWeight: 'bold', color: light.text },
      subtextStyle: {
        fontSize: 14,
        color: light.muted,
        width: SIZE.width - 120,
        overflow: 'break',
      },
    },
  };
}

async function writeChart(dir: string, name: string, option: Option): Promise<string[]> {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, ...SIZE });
  chart.setOption(option);
  const svg = chart.renderToSVGString();
  chart.dispose();
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: SIZE.width * 2 },
    font: { loadSystemFonts: true, defaultFontFamily: 'Arial' },
  })
    .render()
    .asPng();
  await writeFile(join(dir, `${name}.svg`), svg);
  await writeFile(join(dir, `${name}.png`), png);
  return [`${name}.svg`, `${name}.png`];
}

async function allRuns(db: Database, id: number, graphId: string): Promise<ExperimentRun[]> {
  const runs: ExperimentRun[] = [];
  for (;;) {
    const page = await experimentRuns(db, id, { graphId, limit: 10_000, offset: runs.length });
    runs.push(...page.runs);
    if (runs.length >= page.total || page.runs.length === 0) return runs;
  }
}

const slug = (text: string) => text.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');

/** Graphs for box plots: all of them, or the smallest, the middle and the largest. */
function boxGraphs(graphs: { id: string; nodes: number }[]): string[] {
  const bySize = [...graphs].sort((a, b) => a.nodes - b.nodes);
  if (bySize.length <= MAX_BOX_GRAPHS) return bySize.map((g) => g.id);
  return [bySize[0]!, bySize[bySize.length >> 1]!, bySize.at(-1)!].map((g) => g.id);
}

interface Context {
  db: Database;
  dir: string;
  experiment: Experiment;
  series: Series[];
  names: ReadonlyMap<string, string>;
  /** Files written, relative to the folder, with what they show. */
  files: { file: string; caption: string }[];
}

async function tables(c: Context, summary: ExperimentSummary, label: string, base: string) {
  const { experiment, series } = c;
  const graphs = experiment.config.plan.graphs;
  const onGrids = graphs.every((g) => g.kind === 'grid');
  const nodes = new Map(graphs.map((g) => [g.id, g.nodes]));
  const csv = summaryCsvRows(series, summary.rows, nodes);
  await writeFile(join(c.dir, `${base}.csv`), toCsv(csv.header, csv.rows));
  const parts = [
    `# ${label}: ${experiment.name} №${experiment.id}`,
    '',
    conditionsLine(experiment),
    '',
  ];
  for (const graph of graphs) {
    const rows = summary.rows.filter((r) => r.graphId === graph.id);
    if (rows.length === 0) continue;
    const table = summaryTable(series, rows, onGrids);
    const size = graph.nodes.toLocaleString('uk-UA');
    parts.push(
      `## ${c.names.get(graph.id) ?? graph.id} (${graph.id}, ${size} вершин, ${rows[0]!.count} пар)`,
      '',
      toMarkdown(table.header, table.rows),
      '',
    );
  }
  await writeFile(join(c.dir, `${base}.md`), parts.join('\n'));
  c.files.push({ file: `${base}.csv`, caption: label }, { file: `${base}.md`, caption: label });
}

async function charts(c: Context, summary: ExperimentSummary) {
  const { experiment, series, db } = c;
  const t = uk.experiments;
  const light = THEMES.light;
  const graphs = experiment.config.plan.graphs;
  const onGrids = graphs.every((g) => g.kind === 'grid');
  const nodes = new Map(graphs.map((g) => [g.id, g.nodes]));
  const conditions = conditionsLine(experiment);
  const measures: Measure[] = ['timeMs', 'expanded'];
  const nameOf = (id: string) => c.names.get(id) ?? id;

  const add = async (name: string, caption: string, option: Option) => {
    for (const file of await writeChart(c.dir, name, forPrint(option, caption, conditions))) {
      c.files.push({ file, caption });
    }
  };

  for (const graphId of boxGraphs(graphs)) {
    const rows = summary.rows.filter((r) => r.graphId === graphId);
    for (const m of measures) {
      await add(
        `box-${m}-${slug(graphId)}`,
        `${t.boxTitle}: ${t.measures[m]}, ${nameOf(graphId)} (${t.whiskers})`,
        boxOption(series, rows, m, light),
      );
    }
  }
  if (onGrids) {
    for (const m of ['timeMs', 'expanded', 'scanned'] as const) {
      await add(
        `density-${m}`,
        `${t.densityTitle}: ${m === 'scanned' ? t.table.scanned : t.measures[m]}`,
        densityOption(series, summary.rows, m, light),
      );
    }
  } else if (graphs.length > 1) {
    for (const m of measures) {
      await add(
        `scale-${m}`,
        `${t.scaleTitle}: ${t.measures[m]}`,
        scaleOption(series, summary.rows, nodes, m, light),
      );
    }
  }
  // Dijkstra ranks of random pairs say little: the chart is for the experiment sampled by rank.
  for (const graph of experiment.config.sampling === 'rank' ? graphs : []) {
    const ranks = summary.ranks.filter((r) => r.graphId === graph.id);
    if (ranks.length === 0) continue;
    for (const m of measures) {
      await add(
        `rank-${m}-${slug(graph.id)}`,
        `${t.rankTitle}: ${t.measures[m]}, ${nameOf(graph.id)}`,
        rankOption(series, ranks, m, light),
      );
    }
  }
  // Quality against time matters only where some algorithm may return a longer path.
  for (const graph of graphs) {
    const rows = summary.rows.filter((r) => r.graphId === graph.id);
    if (!rows.some((r) => r.suboptimality && r.suboptimality.max > 1 + 1e-9)) continue;
    await add(
      `scatter-${slug(graph.id)}`,
      `${t.scatterTitle}, ${nameOf(graph.id)}`,
      scatterOption(series, await allRuns(db, experiment.id, graph.id), light),
    );
  }
}

interface PreprocessParams {
  metric?: string;
  landmarks?: number;
  strategy?: string;
  warmup?: boolean;
  power?: { source?: string; mode?: string | null };
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!;

/** E6: what the landmarks cost, and after how many queries they pay for themselves. */
async function preprocessing(c: Context, summary: ExperimentSummary) {
  const { experiment, db } = c;
  const { config } = experiment;
  const rows = await db.preprocessing.findMany({
    where: { graphId: { in: config.plan.graphs.map((g) => g.id) }, algorithm: 'alt' },
    orderBy: { id: 'asc' },
  });
  const groups = new Map<
    string,
    {
      graphId: string;
      landmarks: number;
      best: { ms: number; warmup: boolean }[];
      other: { ms: number; warmup: boolean }[];
      bytes: bigint;
    }
  >();
  for (const row of rows) {
    const p = row.params as PreprocessParams;
    if (p.metric !== config.metric || p.strategy !== config.landmarkStrategy) continue;
    const key = `${row.graphId}|${p.landmarks}`;
    const group = groups.get(key) ?? {
      graphId: row.graphId,
      landmarks: p.landmarks ?? 0,
      best: [],
      other: [],
      bytes: row.bytes,
    };
    const reliable = p.power?.mode === 'best-performance' && p.power.source === 'ac';
    (reliable ? group.best : group.other).push({ ms: row.timeMs, warmup: p.warmup === true });
    groups.set(key, group);
  }
  if (groups.size === 0) return;

  const header = [
    'Граф',
    'Орієнтирів',
    'Передобчислення, с',
    "Пам'ять, МіБ",
    'Запитів до окупності',
    'Вимірів',
    'Режим живлення',
  ];
  const text: string[][] = [];
  const raw: (string | number | null)[][] = [];
  const sorted = [...groups.values()].sort(
    (a, b) => a.graphId.localeCompare(b.graphId) || a.landmarks - b.landmarks,
  );
  for (const g of sorted) {
    const best = latestSeries(g.best);
    const reliable = best.length > 0;
    const samples = reliable ? best : latestSeries(g.other);
    if (samples.length === 0) continue;
    const ms = median(samples);
    const mib = Number(g.bytes) / 2 ** 20;
    const rowsOfGraph = summary.rows.filter((r) => r.graphId === g.graphId);
    const astar = rowsOfGraph.find((r) => r.algorithm === 'astar');
    const alt = rowsOfGraph.find((r) => r.algorithm === 'alt' && r.landmarks === g.landmarks);
    const even = astar && alt ? breakEven(ms, astar.timeMs.median, alt.timeMs.median) : null;
    const mode = reliable
      ? 'найвища продуктивність'
      : 'не в режимі найвищої продуктивності (не порівнювати)';
    text.push([
      c.names.get(g.graphId) ?? g.graphId,
      String(g.landmarks),
      formatNumber(ms / 1000),
      formatNumber(mib),
      even === null ? '—' : even.toLocaleString('uk-UA'),
      String(samples.length),
      mode,
    ]);
    raw.push([g.graphId, g.landmarks, ms / 1000, mib, even, samples.length, mode]);
  }
  await writeFile(join(c.dir, 'preprocessing.csv'), toCsv(header, raw));
  await writeFile(
    join(c.dir, 'preprocessing.md'),
    [
      `# Передобчислення ALT і точка беззбитковості: ${experiment.name} №${experiment.id}`,
      '',
      'Час — медіана найновішої серії вимірів графа й кількості орієнтирів.',
      '',
      'Запитів до окупності = час передобчислення / (медіана часу A* − медіана часу ALT). «—»: ALT не швидший за A*.',
      '',
      toMarkdown(header, text),
      '',
    ].join('\n'),
  );
  const caption = 'Передобчислення ALT';
  c.files.push({ file: 'preprocessing.csv', caption }, { file: 'preprocessing.md', caption });
}

async function figures(
  db: Database,
  experiment: Experiment,
  out: string,
  names: ReadonlyMap<string, string>,
) {
  const dir = join(out, slug(experiment.name));
  await mkdir(dir, { recursive: true });
  const c: Context = { db, dir, experiment, series: seriesOf(experiment), names, files: [] };
  const notes = RUN_NOTES[experiment.id];
  await writeFile(
    join(dir, 'conditions.md'),
    conditionsMarkdown(experiment) +
      (notes ? ['', '## Примітки', '', ...notes.map((n) => `- ${n}`), ''].join('\n') : ''),
  );
  c.files.push({ file: 'conditions.md', caption: 'Умови вимірювання' });

  const summary = await experimentSummary(db, experiment.id);
  await tables(c, summary, 'Зведення', 'summary');
  const centres = experiment.config.plan.graphs.flatMap((g) =>
    g.centres ? [{ graphId: g.id, vertices: g.centres }] : [],
  );
  if (centres.length > 0) {
    const only = await experimentSummary(db, experiment.id, centres);
    await tables(c, only, 'Лише пари обласних центрів', 'summary-centres');
  }
  await charts(c, summary);
  if (experiment.name === 'E6') await preprocessing(c, summary);
  return c.files;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, only: { type: 'string' }, experiment: { type: 'string' } },
    args: process.argv.slice(2).filter((a) => a !== '--'),
  });
  loadRootEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set: copy .env.example to .env');
  const out = resolve(REPO_ROOT, values.out ?? 'docs/thesis-figures');
  const graphsDir = resolve(REPO_ROOT, process.env.GRAPHS_DIR ?? './data/graphs');
  const names = new Map((await readGraphMetas(graphsDir)).graphs.map((g) => [g.id, g.name_uk]));

  const db = createDatabase(url);
  try {
    const all = await listExperiments(db);
    const only = values.only?.split(',').map((n) => n.trim().toLowerCase());
    const chosen: Experiment[] = [];
    if (values.experiment) {
      for (const id of values.experiment.split(',').map(Number)) {
        const found = all.find((e) => e.id === id);
        if (!found) throw new Error(`No experiment ${id}`);
        chosen.push(found);
      }
    } else {
      for (const name of NAMES.filter((n) => !only || only.includes(n.toLowerCase()))) {
        // The newest complete one that is not a service series.
        const found = all.find((e) => e.name === name && e.status === 'done' && !e.archived);
        if (found) chosen.push(found);
        else console.log(`${name}: no complete experiment, skipped`);
      }
    }
    await mkdir(out, { recursive: true });
    const index = [
      '# Таблиці й графіки для записки',
      '',
      'Створено командою `pnpm figures` з бази даних. Графіки — SVG і PNG, світла тема.',
      '',
    ];
    for (const experiment of chosen) {
      console.log(`${experiment.name} №${experiment.id}…`);
      const files = await figures(db, experiment, out, names);
      const folder = slug(experiment.name);
      index.push(
        `## ${experiment.name} (№${experiment.id})`,
        '',
        ...files.map((f) => `- [${f.file}](${folder}/${f.file}) — ${f.caption}`),
        '',
      );
      console.log(`  ${files.length} files`);
    }
    await writeFile(join(out, 'README.md'), index.join('\n'));
    console.log(`Written to ${out}`);
  } finally {
    await db.$disconnect();
  }
}

await main();
