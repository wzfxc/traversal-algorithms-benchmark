import { ALGORITHM_COLORS, ALGORITHM_NAMES, uk, type RouteResult } from '@pathfinding/shared';

import type { MapOutcome } from '@/lib/map-store';

interface Column {
  label: string;
  value: (result: RouteResult) => number;
  digits?: number;
  /** Whether the smallest value among the compared algorithms is marked. */
  compared?: boolean;
}

const COLUMNS: Column[] = [
  { label: uk.map.distance, value: (r) => r.pathLengthMeters / 1000, digits: 2, compared: true },
  { label: uk.map.duration, value: (r) => r.pathTimeSeconds / 60, digits: 1, compared: true },
  { label: uk.map.expanded, value: (r) => r.stats.expanded, compared: true },
  { label: uk.map.pushes, value: (r) => r.stats.pushes },
  { label: uk.map.pathVertices, value: (r) => r.path.length },
  { label: uk.map.searchTime, value: (r) => r.stats.timeMs, digits: 1, compared: true },
];

export function MetricsTable({ outcomes }: { outcomes: MapOutcome[] }) {
  const found = outcomes.filter((o) => o.result.found);
  const best = (column: Column) => Math.min(...found.map((o) => column.value(o.result)));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="metrics">
        <caption className="sr-only">{uk.map.results}</caption>
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-1 pr-3 font-normal">{uk.map.algorithm}</th>
            {COLUMNS.map((column) => (
              <th key={column.label} className="px-2 py-1 text-right font-normal">
                {column.label}
              </th>
            ))}
            <th className="py-1 pl-3 font-normal">{uk.map.guarantee}</th>
          </tr>
        </thead>
        <tbody>
          {outcomes.map(({ result }) => (
            <tr key={result.algorithm} className="border-b last:border-0">
              <th scope="row" className="py-1 pr-3 text-left font-medium">
                <span
                  className="mr-2 inline-block size-3 rounded-full"
                  style={{ background: ALGORITHM_COLORS[result.algorithm] }}
                />
                {ALGORITHM_NAMES[result.algorithm]}
              </th>
              {COLUMNS.map((column) => {
                if (!result.found && column.compared) {
                  return (
                    <td key={column.label} className="px-2 py-1 text-right">
                      —
                    </td>
                  );
                }
                const value = column.value(result);
                const isBest = found.length > 1 && column.compared && value === best(column);
                return (
                  <td
                    key={column.label}
                    className={`px-2 py-1 text-right tabular-nums ${isBest ? 'font-bold underline' : ''}`}
                  >
                    {value.toLocaleString('uk-UA', { maximumFractionDigits: column.digits ?? 0 })}
                  </td>
                );
              })}
              <td className="py-1 pl-3 text-xs">
                {!result.found
                  ? uk.metrics.noPath
                  : result.optimal
                    ? uk.map.guaranteed
                    : uk.map.notGuaranteed}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
