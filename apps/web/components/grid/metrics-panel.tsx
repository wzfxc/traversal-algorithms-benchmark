import { uk, type RouteResult } from '@pathfinding/shared';

import type { Outcome } from '@/lib/store';

interface Row {
  label: string;
  value: (result: RouteResult) => number | null;
  digits?: number;
  /** Whether the smallest value among the compared algorithms is marked. */
  compared?: boolean;
}

const ROWS: Row[] = [
  { label: uk.metrics.cost, value: (r) => r.cost, digits: 2, compared: true },
  { label: uk.metrics.steps, value: (r) => (r.found ? r.path.length - 1 : null) },
  { label: uk.metrics.expanded, value: (r) => r.stats.expanded, compared: true },
  // The measure that compares Jump Point Search with the others.
  { label: uk.metrics.scanned, value: (r) => r.stats.scanned, compared: true },
  { label: uk.metrics.pushes, value: (r) => r.stats.pushes },
  { label: uk.metrics.time, value: (r) => r.stats.timeMs, digits: 2 },
];

const format = (value: number, digits = 0) =>
  value.toLocaleString('uk-UA', { maximumFractionDigits: digits });

/** The metrics of one algorithm, with the best values among all compared ones in bold. */
export function MetricsPanel({ outcome, all }: { outcome: Outcome; all: Outcome[] }) {
  const { result } = outcome;
  const best = (row: Row) =>
    Math.min(...all.map((o) => (o.result.found ? (row.value(o.result) ?? Infinity) : Infinity)));

  return (
    <div className="text-sm" data-testid={`metrics-${outcome.algorithm}`}>
      {!result.found && <p className="font-medium text-destructive">{uk.metrics.noPath}</p>}
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-x-4 gap-y-1">
        {ROWS.map((row) => {
          const value = row.value(result);
          const isBest = all.length > 1 && row.compared && result.found && value === best(row);
          return (
            <div key={row.label}>
              <dt className="text-xs text-muted-foreground">{row.label}</dt>
              <dd className={`tabular-nums ${isBest ? 'font-bold underline' : ''}`}>
                {value === null ? '—' : format(value, row.digits)}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-1 text-xs text-muted-foreground">
        {result.optimal ? uk.metrics.optimal : uk.metrics.notOptimal}
        {result.trace && result.trace.stride > 1 && (
          <> · {uk.metrics.sampled.replace('{stride}', String(result.trace.stride))}</>
        )}
      </p>
    </div>
  );
}
