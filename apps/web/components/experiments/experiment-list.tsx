'use client';

import { uk, variantLabel } from '@pathfinding/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';

import { errorText, fetchExperiments } from '@/lib/api';

import { ExperimentForm } from './experiment-form';
import { pollWhileActive, Status } from './status';

export function ExperimentList() {
  const experiments = useQuery({
    queryKey: ['experiments'],
    queryFn: fetchExperiments,
    refetchInterval: (query) => pollWhileActive(query.state.data),
  });

  const [showArchived, setShowArchived] = useState(false);
  const visible = experiments.data?.filter((e) => showArchived || !e.archived);
  const archivedCount = experiments.data?.filter((e) => e.archived).length ?? 0;

  return (
    <div className="flex gap-6">
      <ExperimentForm />
      <div className="min-w-0 flex-1 space-y-3">
        <h1 className="text-lg font-semibold">{uk.nav.experiments}</h1>
        {experiments.error && (
          <p role="alert" className="text-sm text-destructive">
            {errorText(experiments.error)}
          </p>
        )}
        {experiments.isLoading && <p role="status">{uk.experiments.loading}</p>}
        {archivedCount > 0 && (
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(event) => setShowArchived(event.target.checked)}
            />
            {uk.experiments.showArchived} ({archivedCount})
          </label>
        )}
        {experiments.data?.length === 0 && (
          <p className="text-sm text-muted-foreground">{uk.experiments.empty}</p>
        )}
        {experiments.data && experiments.data.length > 0 && visible?.length === 0 && (
          <p className="text-sm text-muted-foreground">{uk.experiments.onlyArchived}</p>
        )}
        {!!visible?.length && (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                {Object.values(uk.experiments.columns).map((label) => (
                  <th key={label} className="py-1 pr-3 font-normal">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((experiment) => (
                <tr key={experiment.id} className="border-b align-top last:border-0">
                  <td className="py-2 pr-3">
                    <Link className="font-medium underline" href={`/experiments/${experiment.id}`}>
                      #{experiment.id} {experiment.name}
                    </Link>
                    {experiment.archived && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        ({uk.experiments.archived})
                      </span>
                    )}
                    <div className="text-xs text-muted-foreground">
                      {experiment.source === 'cli' ? 'CLI' : uk.experiments.web},{' '}
                      {new Date(experiment.createdAt).toLocaleString('uk-UA')}
                    </div>
                  </td>
                  <td className="py-2 pr-3">
                    <Status experiment={experiment} />
                  </td>
                  <td className="py-2 pr-3 text-xs">
                    {experiment.config.plan.graphs.map((g) => g.id).join(', ')}
                  </td>
                  <td className="py-2 pr-3 text-xs">
                    {experiment.config.algorithms.map(variantLabel).join(', ')}
                  </td>
                  <td className="py-2 text-xs">
                    {uk.experiments.metric[experiment.config.metric]}; {uk.experiments.repeats}:{' '}
                    {experiment.config.repeats}; seed: {experiment.config.seed}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
