import { uk, type Experiment } from '@pathfinding/shared';

export function Status({ experiment }: { experiment: Experiment }) {
  const { status, progress, error } = experiment;
  const active = status === 'running' || status === 'queued';
  return (
    <div className="min-w-44 space-y-1">
      <span className={status === 'failed' ? 'text-destructive' : undefined}>
        {uk.experiments.status[status]}
      </span>{' '}
      <span className="text-xs tabular-nums text-muted-foreground">
        {progress.done}/{progress.total} {uk.experiments.pairsShort}
      </span>
      {active && (
        <progress
          className="block h-1.5 w-full"
          max={progress.total}
          value={progress.done}
          aria-label={uk.experiments.progress}
        />
      )}
      {experiment.powerChanged && (
        <p className="text-xs text-amber-600">⚠ {uk.experiments.powerChangedShort}</p>
      )}
      {error && <p className="max-w-md text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Poll while something is still to be measured. */
export const pollWhileActive = (experiments: Experiment[] | undefined): number | false =>
  experiments?.some((e) => e.status === 'queued' || e.status === 'running') ? 2000 : false;
