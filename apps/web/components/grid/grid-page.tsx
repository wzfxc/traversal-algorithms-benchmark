'use client';

import { ALGORITHM_COLORS, ALGORITHM_NAMES, uk } from '@pathfinding/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { PlayerControls } from '@/components/player-controls';
import { Button } from '@/components/ui/button';
import { RequestError, searchGrid } from '@/lib/api';
import { toRequest } from '@/lib/grid-model';
import { DEFAULT_PAGE, useGridStore, type Outcome } from '@/lib/store';
import { decodeState, encodeState } from '@/lib/url-state';

import { GridCanvas } from './grid-canvas';
import { MetricsPanel } from './metrics-panel';
import { SettingsPanel } from './settings-panel';

function errorText(error: Error): string {
  const known: Record<string, string> = uk.errors;
  return (error instanceof RequestError && known[error.code]) || error.message;
}

/** Keep the query string and the page state the same. */
function useUrlState(): { truncated: boolean } {
  const [truncated, setTruncated] = useState(false);
  useEffect(() => {
    const { load } = useGridStore.getState();
    load(decodeState(window.location.search, DEFAULT_PAGE));
    let pending = 0;
    const write = () => {
      pending = 0;
      const { grid, settings, algorithms } = useGridStore.getState();
      const { query, truncated } = encodeState({ grid, settings, algorithms });
      setTruncated(truncated);
      window.history.replaceState(null, '', `?${query}`);
    };
    const unsubscribe = useGridStore.subscribe((state, previous) => {
      // Not on animation frames, and not on every cell of a stroke.
      if (state.revision !== previous.revision) {
        window.clearTimeout(pending);
        pending = window.setTimeout(write, 200);
      }
    });
    write();
    return () => {
      unsubscribe();
      window.clearTimeout(pending);
    };
  }, []);
  return { truncated };
}

export function GridPage() {
  const { truncated } = useUrlState();
  const algorithms = useGridStore((state) => state.algorithms);
  const outcomes = useGridStore((state) => state.outcomes);
  const revision = useGridStore((state) => state.revision);

  const search = useMutation({
    mutationFn: async (asked: number): Promise<{ asked: number; results: Outcome[] }> => {
      const { grid, settings, algorithms } = useGridStore.getState();
      const results = await Promise.all(
        algorithms.map(async (algorithm) => ({
          algorithm,
          ...(await searchGrid(toRequest(grid, algorithm, settings))),
        })),
      );
      return { asked, results };
    },
    onSuccess: ({ asked, results }) => useGridStore.getState().setOutcomes(asked, results),
  });
  const { reset } = search;
  // An error belongs to the question that was asked; a changed question clears it.
  useEffect(() => reset(), [revision, reset]);

  return (
    <div className="flex gap-6">
      <SettingsPanel />
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-4">
          <Button onClick={() => search.mutate(revision)} disabled={search.isPending}>
            {search.isPending ? uk.grid.running : uk.grid.run}
          </Button>
          <div className="min-w-0 flex-1">
            <PlayerControls useStore={useGridStore} />
          </div>
        </div>

        {search.error && (
          <p
            role="alert"
            className="rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            <strong>{uk.errors.title}.</strong> {errorText(search.error)}
          </p>
        )}
        {algorithms.some((id) => id.startsWith('bi')) && (
          <p className="text-xs text-muted-foreground">{uk.grid.backward}</p>
        )}
        {truncated && <p className="text-xs text-muted-foreground">{uk.grid.notInLink}</p>}

        <div className={`grid gap-4 ${algorithms.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {algorithms.map((algorithm) => {
            const outcome = outcomes.find((o) => o.algorithm === algorithm);
            return (
              <figure key={algorithm} className="min-w-0 space-y-2">
                <figcaption className="flex items-center gap-2 text-sm font-medium">
                  <span
                    className="size-3 shrink-0 rounded-full"
                    style={{ background: ALGORITHM_COLORS[algorithm] }}
                  />
                  {ALGORITHM_NAMES[algorithm]}
                </figcaption>
                <GridCanvas algorithm={algorithm} compact={algorithms.length > 2} />
                {outcome && <MetricsPanel outcome={outcome} all={outcomes} />}
              </figure>
            );
          })}
        </div>
      </div>
    </div>
  );
}
