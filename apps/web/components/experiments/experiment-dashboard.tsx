'use client';

import { SIGNIFICANCE_PERCENT, uk, type Experiment } from '@pathfinding/shared';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  errorText,
  experimentCsvUrl,
  fetchAllRuns,
  fetchExperiment,
  fetchSummary,
} from '@/lib/api';
import {
  boxOption,
  compareHref,
  densityOption,
  rankOption,
  scaleOption,
  scatterOption,
  seriesOf,
  type Measure,
  type ScatterPoint,
} from '@/lib/experiment-charts';

import { pollWhileActive, Status } from './status';
import { SummaryTable } from './summary-table';

const Chart = dynamic(() => import('./chart'), { ssr: false });

const modeName = (mode: string): string =>
  (uk.experiments.powerModes as Record<string, string>)[mode] ?? mode;

function Conditions({ experiment }: { experiment: Experiment }) {
  const { config, sessions } = experiment;
  const t = uk.experiments;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">{t.conditions}</summary>
      <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
        <li>
          {t.metric[config.metric]}; {t.repeats}: {config.repeats}; {t.warmup}: {config.warmup};
          seed: {config.seed}; {t.sampling[config.sampling]}; {t.isolation[config.isolation]}
        </li>
        {config.plan.pairsExperimentId !== undefined && (
          <li>
            {t.pairsFrom}{' '}
            <Link className="underline" href={`/experiments/${config.plan.pairsExperimentId}`}>
              #{config.plan.pairsExperimentId} {config.pairsFrom}
            </Link>
          </li>
        )}
        {config.plan.skippedPartial.length > 0 && (
          <li>
            {t.skippedPartial}: {config.plan.skippedPartial.join(', ')}
          </li>
        )}
        {sessions.map((s) => (
          <li key={s.startedAt}>
            {new Date(s.startedAt).toLocaleString('uk-UA')}: {s.cpu},{' '}
            {Math.round(s.ramBytes / 2 ** 30)} ГБ, {s.os}, Node {s.node}, commit{' '}
            {s.gitCommit?.slice(0, 7) ?? '—'}
            {s.gitDirty ? '+' : ''}, {t.power[s.power.source]}
            {s.power.plan ? ` (${s.power.plan})` : ''}
            {s.power.mode ? `, ${modeName(s.power.mode)}` : ''}
            {s.affinity ? `, ${t.affinity} ${s.affinity}` : ''}, {t.workers}: {s.workers}
            {'; '}
            {s.powerAtEnd ? `${t.powerAtEnd} ${t.power[s.powerAtEnd.source]}` : t.powerNotRecorded}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ExperimentDashboard({ id }: { id: number }) {
  const router = useRouter();
  const t = uk.experiments;
  const [graphChoice, setGraphId] = useState<string>();
  const [hidden, setHidden] = useState<string[]>([]);
  const [measure, setMeasure] = useState<Measure>('timeMs');

  const experiment = useQuery({
    queryKey: ['experiment', id],
    queryFn: () => fetchExperiment(id),
    refetchInterval: (query) => pollWhileActive(query.state.data && [query.state.data]),
  });
  const done = experiment.data?.progress.done ?? 0;
  const status = experiment.data?.status;
  const graphId = graphChoice ?? experiment.data?.config.plan.graphs[0]?.id;
  // Refetched only when the experiment has finished: aggregating a running one costs time.
  const summary = useQuery({
    queryKey: ['summary', id, status],
    queryFn: () => fetchSummary(id),
    enabled: done > 0,
  });
  // Experiments on the towns of a graph (E7) also have a summary of the pairs of oblast centres.
  const hasCentres = experiment.data?.config.plan.graphs.some((g) => g.centres) ?? false;
  const centres = useQuery({
    queryKey: ['summary', id, status, 'centres'],
    queryFn: () => fetchSummary(id, 'centres'),
    enabled: done > 0 && hasCentres,
  });
  const runs = useQuery({
    queryKey: ['runs', id, graphId, status],
    queryFn: () => fetchAllRuns(id, graphId!),
    enabled: done > 0 && graphId !== undefined,
  });

  const error = experiment.error ?? summary.error ?? runs.error;
  if (!experiment.data) {
    return error ? (
      <p role="alert" className="text-sm text-destructive">
        {errorText(error)}
      </p>
    ) : (
      <p role="status">{t.loading}</p>
    );
  }

  const { config } = experiment.data;
  const all = seriesOf(experiment.data);
  const series = all.filter((s) => !hidden.includes(s.key));
  const rows = summary.data?.rows ?? [];
  const graphRows = rows.filter((r) => r.graphId === graphId);
  const ranks = (summary.data?.ranks ?? []).filter((r) => r.graphId === graphId);
  const nodes = new Map(config.plan.graphs.map((g) => [g.id, g.nodes]));
  const onGrids = config.plan.graphs.every((g) => g.kind === 'grid');
  const file = (chart: string) => `experiment-${id}-${chart}-${graphId}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-4">
        <div className="mr-auto">
          <Link href="/experiments" className="text-xs underline">
            {t.back}
          </Link>
          <h1 className="text-lg font-semibold">
            #{id} {experiment.data.name}
            {experiment.data.archived && (
              <span className="ml-2 rounded border px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
                {t.archived}
              </span>
            )}
          </h1>
        </div>
        <Status experiment={experiment.data} />
        <Button asChild variant="outline" size="sm" disabled={done === 0}>
          <a href={experimentCsvUrl(id)}>{t.exportCsv}</a>
        </Button>
      </div>
      {experiment.data.powerChanged && (
        <p role="alert" className="rounded-md border border-amber-500 p-3 text-sm">
          {t.powerChanged}
        </p>
      )}
      {experiment.data.sessions.some(
        (s) => s.power.mode && s.power.mode !== 'best-performance',
      ) && (
        <p role="alert" className="rounded-md border border-amber-500 p-3 text-sm">
          {t.slowMode}
        </p>
      )}
      <Conditions experiment={experiment.data} />
      <p className="text-xs text-muted-foreground" data-testid="significance">
        {t.significance.replace('{percent}', String(SIGNIFICANCE_PERCENT))}
      </p>

      {/* One row of filters that scope everything below. */}
      <div className="flex flex-wrap items-center gap-4">
        <Select value={graphId ?? ''} onValueChange={(value) => value && setGraphId(value)}>
          <SelectTrigger className="w-64" aria-label={uk.map.graph}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {config.plan.graphs.map((g) => (
              <SelectItem key={g.id} value={g.id}>
                {g.id} ({g.nodes.toLocaleString('uk-UA')} {uk.map.vertices})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label={t.measure}
          value={measure}
          onValueChange={(value) =>
            (value === 'timeMs' || value === 'expanded') && setMeasure(value)
          }
        >
          {(['timeMs', 'expanded'] as const).map((value) => (
            <ToggleGroupItem key={value} value={value} className="px-3">
              {t.measures[value]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex flex-wrap gap-1">
          {all.map((s) => {
            const shown = !hidden.includes(s.key);
            return (
              <Button
                key={s.key}
                variant={shown ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={shown}
                onClick={() =>
                  setHidden(shown ? [...hidden, s.key] : hidden.filter((k) => k !== s.key))
                }
              >
                <span
                  className="size-3 rounded-full"
                  style={{
                    background: shown ? s.color : 'transparent',
                    border: `2px solid ${s.color}`,
                  }}
                />
                {s.label}
              </Button>
            );
          })}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {errorText(error)}
        </p>
      )}
      {done === 0 ? (
        <p className="text-sm text-muted-foreground">{t.noResults}</p>
      ) : !summary.data ? (
        <p role="status">{t.loading}</p>
      ) : (
        <>
          <SummaryTable series={series} rows={graphRows} scanned={onGrids} />
          {centres.data && (
            <section className="space-y-1" data-testid="centres-summary">
              <h2 className="text-sm font-medium">
                {t.centresTitle.replace(
                  '{pairs}',
                  String(centres.data.rows.find((r) => r.graphId === graphId)?.count ?? 0),
                )}
              </h2>
              <SummaryTable
                series={series}
                rows={centres.data.rows.filter((r) => r.graphId === graphId)}
                scanned={false}
              />
            </section>
          )}
          <div className="grid grid-cols-2 gap-3">
            {(['timeMs', 'expanded'] as const).map((value) => (
              <Chart
                key={value}
                title={`${t.boxTitle}: ${t.measures[value]} (${t.whiskers})`}
                name={file(`box-${value}`)}
                build={(theme) => boxOption(series, graphRows, value, theme)}
                note={
                  series.some((s) => ['bfs', 'dfs'].includes(s.variant.algorithm))
                    ? `${t.boxNote} ${t.blindNote}`
                    : t.boxNote
                }
              />
            ))}
            {onGrids ? (
              (['timeMs', 'scanned'] as const).map((value) => (
                <Chart
                  key={value}
                  title={`${t.densityTitle}: ${value === 'scanned' ? t.table.scanned : t.measures[value]}`}
                  name={`experiment-${id}-density-${value}`}
                  build={(theme) => densityOption(series, rows, value, theme)}
                  note={t.densityNote}
                />
              ))
            ) : (
              <Chart
                title={`${t.scaleTitle}: ${t.measures[measure]}`}
                name={`experiment-${id}-scale-${measure}`}
                build={(theme) => scaleOption(series, rows, nodes, measure, theme)}
                note={config.plan.graphs.length > 1 ? t.scaleNote : t.scaleOneGraph}
              />
            )}
            <Chart
              title={`${t.rankTitle}: ${t.measures[measure]}`}
              name={file(`rank-${measure}`)}
              build={(theme) => rankOption(series, ranks, measure, theme)}
              note={t.rankNote}
            />
          </div>
          {runs.data ? (
            <Chart
              title={t.scatterTitle}
              name={file('scatter')}
              height={420}
              build={(theme) => scatterOption(series, runs.data, theme)}
              note={t.openPair}
              onClick={(data) =>
                router.push(compareHref((data as ScatterPoint).run, config.metric))
              }
            />
          ) : (
            <p role="status">{t.loading}</p>
          )}
        </>
      )}
    </div>
  );
}
