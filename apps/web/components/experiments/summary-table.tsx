import { uk, type SummaryRow } from '@pathfinding/shared';

import { formatNumber, variantKey, type Series } from '@/lib/experiment-charts';

const percent = (share: number) =>
  share.toLocaleString('uk-UA', { style: 'percent', maximumFractionDigits: 1 });

/** The numbers behind the charts, for the selected graph. */
export function SummaryTable({
  series,
  rows,
  scanned,
}: {
  series: Series[];
  rows: SummaryRow[];
  /** Show the cells looked at: for grids. */
  scanned: boolean;
}) {
  const t = uk.experiments.table;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums" data-testid="summary">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th />
            <th className="px-2 font-normal" colSpan={6}>
              {uk.experiments.measures.timeMs}
            </th>
            <th className="border-l px-2 font-normal" colSpan={scanned ? 4 : 3}>
              {uk.experiments.measures.expanded}
            </th>
            <th className="border-l px-2 font-normal" colSpan={2}>
              {uk.experiments.suboptimality}
            </th>
          </tr>
          <tr className="border-b text-right text-xs text-muted-foreground">
            {[
              [t.algorithm, 'text-left'],
              [t.median],
              [t.meanRatio],
              [t.quartiles],
              [t.p95],
              [t.mean],
              [t.nsPerExpanded],
              [t.median, 'border-l'],
              [t.quartiles],
              [t.p95],
              ...(scanned ? [[t.scanned]] : []),
              [t.optimalShare, 'border-l'],
              [t.maxRatio],
            ].map(([label, className], i) => (
              <th key={i} className={`px-2 py-1 font-normal ${className ?? ''}`}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {series.map((s) => {
            const row = rows.find((r) => variantKey(r) === s.key);
            if (!row) return null;
            const { timeMs, expanded, suboptimality } = row;
            const cells: [string, string?][] = [
              [formatNumber(timeMs.median)],
              // Next to the time: a fast search is no use if its path is long (BFS, DFS).
              [suboptimality ? `×${formatNumber(suboptimality.mean, 4)}` : '—'],
              [`${formatNumber(timeMs.p25)} – ${formatNumber(timeMs.p75)}`],
              [formatNumber(timeMs.p95)],
              [`${formatNumber(timeMs.mean)} ± ${formatNumber(timeMs.ci95, 2)}`],
              [row.nsPerExpanded === null ? '—' : formatNumber(row.nsPerExpanded)],
              [formatNumber(expanded.median), 'border-l'],
              [`${formatNumber(expanded.p25)} – ${formatNumber(expanded.p75)}`],
              [formatNumber(expanded.p95)],
              ...(scanned ? ([[formatNumber(row.scanned)]] as [string][]) : []),
              [percent(row.optimalShare), 'border-l'],
              [suboptimality ? formatNumber(suboptimality.max, 5) : '—'],
            ];
            return (
              <tr key={s.key} className="border-b text-right last:border-0">
                <th scope="row" className="px-2 py-1 text-left font-medium whitespace-nowrap">
                  <span
                    className="mr-2 inline-block size-3 rounded-full"
                    style={{ background: s.color }}
                  />
                  {s.label}
                </th>
                {cells.map(([value, className], i) => (
                  <td key={i} className={`px-2 py-1 whitespace-nowrap ${className ?? ''}`}>
                    {value}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
