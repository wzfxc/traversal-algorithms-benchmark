/** The raw results as CSV, one line per run, for analysis outside the application. */

export const CSV_COLUMNS = [
  'experiment_id',
  'graph_id',
  'nodes',
  'seq',
  'source',
  'target',
  'crow_distance_m',
  'dijkstra_rank',
  'optimal_cost',
  'algorithm',
  'metric',
  'heuristic',
  'weight',
  'landmarks',
  'time_ms_median',
  'time_ms_samples',
  'expanded',
  'relaxed',
  'scanned',
  'max_frontier',
  'cost',
  'path_nodes',
  'path_length_m',
  'path_time_s',
  'suboptimality',
  'found',
] as const;

export type CsvRow = Record<
  (typeof CSV_COLUMNS)[number],
  string | number | boolean | number[] | null | undefined
>;

/** Samples are joined by `;`; missing values are empty. */
function field(value: CsvRow[keyof CsvRow]): string {
  const text = Array.isArray(value) ? value.join(';') : String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const csvHeader = `${CSV_COLUMNS.join(',')}\n`;

export const csvLine = (row: CsvRow): string =>
  `${CSV_COLUMNS.map((column) => field(row[column])).join(',')}\n`;
