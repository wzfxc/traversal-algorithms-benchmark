/**
 * The text of the figures for the thesis: tables as CSV and Markdown, the conditions of a
 * measurement. Pure functions, so that their format is tested without a database.
 */
import {
  SIGNIFICANCE_PERCENT,
  uk,
  type Environment,
  type Experiment,
  type SummaryRow,
} from '@pathfinding/shared';

import { formatNumber, variantKey, type Series } from '../../web/lib/experiment-charts';

const t = uk.experiments;

const percent = (share: number) =>
  share.toLocaleString('uk-UA', { style: 'percent', maximumFractionDigits: 1 });

export interface Table {
  header: string[];
  /** Cells for reading (Ukrainian number format). */
  rows: string[][];
  /** The same rows with plain numbers for CSV, `.` as the decimal separator. */
  raw: (string | number | null)[][];
}

/** One row per variant of one graph; the columns are those of the page of the experiment. */
export function summaryTable(series: Series[], rows: SummaryRow[], scanned: boolean): Table {
  const header = [
    t.table.algorithm,
    `${t.measures.timeMs}: ${t.table.median}`,
    t.table.meanRatio,
    `${t.measures.timeMs}: ${t.table.quartiles}`,
    `${t.measures.timeMs}: ${t.table.p95}`,
    `${t.measures.timeMs}: ${t.table.mean}`,
    t.table.nsPerExpanded,
    `${t.measures.expanded}: ${t.table.median}`,
    `${t.measures.expanded}: ${t.table.quartiles}`,
    `${t.measures.expanded}: ${t.table.p95}`,
    ...(scanned ? [t.table.scanned] : []),
    t.table.optimalShare,
    t.table.maxRatio,
  ];
  const table: Table = { header, rows: [], raw: [] };
  for (const s of series) {
    const row = rows.find((r) => variantKey(r) === s.key);
    if (!row) continue;
    const { timeMs, expanded, suboptimality } = row;
    table.rows.push([
      s.label,
      formatNumber(timeMs.median),
      suboptimality ? `×${formatNumber(suboptimality.mean, 4)}` : '—',
      `${formatNumber(timeMs.p25)} – ${formatNumber(timeMs.p75)}`,
      formatNumber(timeMs.p95),
      `${formatNumber(timeMs.mean)} ± ${formatNumber(timeMs.ci95, 2)}`,
      row.nsPerExpanded === null ? '—' : formatNumber(row.nsPerExpanded),
      formatNumber(expanded.median),
      `${formatNumber(expanded.p25)} – ${formatNumber(expanded.p75)}`,
      formatNumber(expanded.p95),
      ...(scanned ? [formatNumber(row.scanned)] : []),
      percent(row.optimalShare),
      suboptimality ? formatNumber(suboptimality.max, 5) : '—',
    ]);
  }
  return table;
}

/** All numbers of all graphs in one flat table, for Excel and pandas. */
export function summaryCsvRows(
  series: Series[],
  rows: SummaryRow[],
  nodes: ReadonlyMap<string, number>,
): { header: string[]; rows: (string | number | null)[][] } {
  const header = [
    'graph',
    'nodes',
    'algorithm',
    'pairs',
    'time_ms_median',
    'time_ms_p25',
    'time_ms_p75',
    'time_ms_p95',
    'time_ms_mean',
    'time_ms_ci95',
    'ns_per_expanded',
    'expanded_median',
    'expanded_p25',
    'expanded_p75',
    'expanded_p95',
    'scanned_median',
    'optimal_share',
    'suboptimality_mean',
    'suboptimality_max',
  ];
  const out: (string | number | null)[][] = [];
  for (const row of rows) {
    const s = series.find((candidate) => candidate.key === variantKey(row));
    if (!s) continue;
    out.push([
      row.graphId,
      nodes.get(row.graphId) ?? null,
      s.label,
      row.count,
      row.timeMs.median,
      row.timeMs.p25,
      row.timeMs.p75,
      row.timeMs.p95,
      row.timeMs.mean,
      row.timeMs.ci95,
      row.nsPerExpanded,
      row.expanded.median,
      row.expanded.p25,
      row.expanded.p75,
      row.expanded.p95,
      row.scanned,
      row.optimalShare,
      row.suboptimality?.mean ?? null,
      row.suboptimality?.max ?? null,
    ]);
  }
  return { header, rows: out };
}

const csvCell = (value: string | number | null): string => {
  if (value === null) return '';
  const text = String(value);
  return /[",\n;]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** With a byte order mark: Excel then reads the Ukrainian letters as UTF-8. */
export const toCsv = (header: string[], rows: (string | number | null)[][]): string =>
  `\uFEFF${[header, ...rows].map((line) => line.map(csvCell).join(',')).join('\n')}\n`;

export const toMarkdown = (header: string[], rows: string[][]): string => {
  const escape = (cell: string) => cell.replaceAll('|', '\\|');
  const line = (cells: string[]) => `| ${cells.map(escape).join(' | ')} |`;
  return [
    line(header),
    line(header.map((_, i) => (i === 0 ? '---' : '---:'))),
    ...rows.map(line),
  ].join('\n');
};

const date = (iso: string): string =>
  new Date(iso).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** `powercfg` prints `GUID  (Name)`: the name is what a reader needs. */
const planName = (plan: string): string => /\(([^)]+)\)\s*$/.exec(plan)?.[1] ?? plan;

const power = (p: Environment['power']): string => {
  const mode = p.mode ? ((t.powerModes as Record<string, string>)[p.mode] ?? p.mode) : null;
  return [t.power[p.source], mode, p.plan && `план «${planName(p.plan)}»`]
    .filter(Boolean)
    .join(', ');
};

/** One line under every figure: where and how the numbers were measured. */
export function conditionsLine(experiment: Experiment): string {
  const session = experiment.sessions[0];
  const where = session
    ? [
        session.cpu,
        `${Math.round(session.ramBytes / 2 ** 30)} ГБ`,
        session.os.replace(/^Windows_NT [\d.]+ x64 \((.*)\)$/, '$1'),
        `Node ${session.node}`,
        power(session.power),
        date(session.startedAt),
      ].join(', ')
    : date(experiment.createdAt);
  return `${experiment.name} №${experiment.id}. ${where}. Різниці часу менші за ${SIGNIFICANCE_PERCENT} % не значущі.`;
}

/** The conditions of a measurement as a Markdown section. */
export function conditionsMarkdown(experiment: Experiment): string {
  const { config } = experiment;
  const lines = [`# ${experiment.name} (експеримент №${experiment.id})`, ''];
  lines.push(
    `**Поріг значущості:** різниці часу менші за ${SIGNIFICANCE_PERCENT} % (±${SIGNIFICANCE_PERCENT} %) не вважаються значущими: це розкид між однаковими прогонами.`,
    '',
  );
  lines.push('## Умови вимірювання', '');
  experiment.sessions.forEach((s, i) => {
    const git = s.gitCommit
      ? `${s.gitCommit.slice(0, 7)}${s.gitDirty ? ' (з незакомічені змінами)' : ''}`
      : '—';
    lines.push(
      ...(experiment.sessions.length > 1 ? [`Сеанс ${i + 1}:`] : []),
      `- Дата й час: ${new Date(s.startedAt).toLocaleString('uk-UA')}`,
      `- Процесор: ${s.cpu}, логічних ядер: ${s.cores}`,
      `- Пам'ять: ${(s.ramBytes / 2 ** 30).toFixed(0)} ГБ`,
      `- ОС: ${s.os}`,
      `- Node.js: ${s.node} (V8 ${s.v8})`,
      `- Режим живлення на початку: ${power(s.power)}`,
      `- Режим живлення наприкінці: ${s.powerAtEnd ? power(s.powerAtEnd) : t.powerNotRecorded}`,
      `- Ядра: ${s.affinity ?? 'без прив’язки'}, воркерів: ${s.workers}`,
      `- Коміт: ${git}`,
      '',
    );
  });
  if (experiment.powerChanged) lines.push(`> ⚠ ${t.powerChanged}`, '');
  if (experiment.sessions.some((s) => s.power.mode && s.power.mode !== 'best-performance')) {
    lines.push(`> ⚠ ${t.slowMode}`, '');
  }
  lines.push('## Параметри', '');
  lines.push(
    `- Метрика: ${config.metric === 'length' ? 'довжина' : 'час у дорозі'}`,
    `- Пари: ${t.sampling[config.sampling]}; повторів: ${config.repeats}; прогрівання: ${config.warmup}; seed: ${config.seed}`,
    `- Ізоляція: ${t.isolation[config.isolation]}${config.pinPerformanceCores ? ', на P-ядрах' : ''}`,
    `- Орієнтири ALT: ${config.landmarkStrategy}`,
    ...(config.plan.pairsExperimentId !== undefined
      ? [`- Пари взято з експерименту №${config.plan.pairsExperimentId} (${config.pairsFrom})`]
      : []),
    ...(config.plan.skippedPartial.length
      ? [`- ${t.skippedPartial}: ${config.plan.skippedPartial.join(', ')}`]
      : []),
    '',
    '| Граф | Вершин | Пар |',
    '| --- | ---: | ---: |',
    ...config.plan.graphs.map(
      (g) => `| ${g.id} | ${g.nodes.toLocaleString('uk-UA')} | ${g.pairs} |`,
    ),
    '',
  );
  return lines.join('\n');
}

/**
 * After how many queries ALT has paid for its landmarks: the preprocessing time divided by the
 * time it saves on one query compared with a plain A*.
 */
export function breakEven(preprocessingMs: number, astarMs: number, altMs: number): number | null {
  const saved = astarMs - altMs;
  return saved > 0 ? Math.ceil(preprocessingMs / saved) : null;
}

/**
 * The timings of the newest series among the measurements of one preprocessing, in the order they
 * were recorded. `bench preprocess` begins every series with a warm-up build, so that a new
 * measurement replaces the older ones instead of being mixed with them.
 */
export function latestSeries(builds: readonly { ms: number; warmup: boolean }[]): number[] {
  let latest: number[] = [];
  let current: number[] | undefined;
  for (const build of builds) {
    if (build.warmup) {
      current = undefined;
      continue;
    }
    if (!current) latest = current = [];
    current.push(build.ms);
  }
  return latest;
}
