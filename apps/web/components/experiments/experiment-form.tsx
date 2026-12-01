'use client';

import {
  ALGORITHM_COLORS,
  ALGORITHM_NAMES,
  algorithmsFor,
  GRAPH_KINDS,
  ONLINE_LIMITS,
  onlineExperimentSchema,
  uk,
  type AlgorithmId,
  type Metric,
} from '@pathfinding/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { createExperiment, errorText, fetchGraphs } from '@/lib/api';

const toggle = <T,>(selected: T[], item: T): T[] =>
  selected.includes(item) ? selected.filter((other) => other !== item) : [...selected, item];

const INPUT = 'h-8 w-full rounded-md border bg-background px-2 text-sm';

export function ExperimentForm() {
  const client = useQueryClient();
  const graphs = useQuery({ queryKey: ['graphs'], queryFn: fetchGraphs, staleTime: Infinity });
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>(['chernivtsi']);
  const [algorithms, setAlgorithms] = useState<AlgorithmId[]>(['dijkstra', 'astar']);
  const [metric, setMetric] = useState<Metric>('length');
  const [numbers, setNumbers] = useState({ pairs: '100', repeats: '3', seed: '42' });

  const request = {
    name: name.trim() || uk.experiments.defaultName,
    graphs: chosen,
    algorithms: algorithms.map((algorithm) => ({ algorithm })),
    metric,
    pairs: Number(numbers.pairs),
    repeats: Number(numbers.repeats),
    seed: Number(numbers.seed),
  };
  const valid = onlineExperimentSchema.safeParse(request).success;

  const create = useMutation({
    mutationFn: () => createExperiment(request),
    onSuccess: () => client.invalidateQueries({ queryKey: ['experiments'] }),
  });

  return (
    <form
      className="w-80 shrink-0 space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <h2 className="font-medium">{uk.experiments.newExperiment}</h2>
      <label className="block text-sm">
        {uk.experiments.name}
        <input
          className={INPUT}
          value={name}
          maxLength={100}
          placeholder={uk.experiments.defaultName}
          onChange={(event) => setName(event.target.value)}
        />
      </label>

      <fieldset className="space-y-1">
        <legend className="text-sm">
          {uk.experiments.graphs} ({chosen.length}/{ONLINE_LIMITS.graphs})
        </legend>
        <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
          {GRAPH_KINDS.flatMap((kind) =>
            (graphs.data ?? [])
              .filter((g) => g.kind === kind && kind !== 'test' && !g.partial)
              .map((g) => (
                <label key={g.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={chosen.includes(g.id)}
                    disabled={!chosen.includes(g.id) && chosen.length >= ONLINE_LIMITS.graphs}
                    onChange={() => setChosen(toggle(chosen, g.id))}
                  />
                  {g.name}
                </label>
              )),
          )}
        </div>
      </fieldset>

      <fieldset className="space-y-1">
        <legend className="text-sm">{uk.grid.algorithms}</legend>
        <div className="grid grid-cols-2 gap-1">
          {algorithmsFor('road').map((id) => {
            const selected = algorithms.includes(id);
            return (
              <Button
                key={id}
                type="button"
                variant={selected ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={selected}
                className="h-auto min-h-8 justify-start whitespace-normal text-left"
                onClick={() => setAlgorithms(toggle(algorithms, id))}
              >
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{
                    background: selected ? ALGORITHM_COLORS[id] : 'transparent',
                    border: `2px solid ${ALGORITHM_COLORS[id]}`,
                  }}
                />
                {ALGORITHM_NAMES[id]}
              </Button>
            );
          })}
        </div>
      </fieldset>

      <ToggleGroup
        type="single"
        variant="outline"
        className="w-full"
        aria-label={uk.map.metric}
        value={metric}
        onValueChange={(value) => (value === 'length' || value === 'time') && setMetric(value)}
      >
        {(['length', 'time'] as const).map((value) => (
          <ToggleGroupItem key={value} value={value} className="flex-1">
            {uk.map.metrics[value]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ['pairs', uk.experiments.pairs, 1, ONLINE_LIMITS.pairs],
            ['repeats', uk.experiments.repeats, 1, ONLINE_LIMITS.repeats],
            ['seed', 'Seed', 0, undefined],
          ] as const
        ).map(([key, label, min, max]) => (
          <label key={key} className="text-sm">
            {label}
            <input
              type="number"
              className={INPUT}
              min={min}
              max={max}
              value={numbers[key]}
              onChange={(event) => setNumbers({ ...numbers, [key]: event.target.value })}
            />
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{uk.experiments.formHint}</p>

      <Button type="submit" disabled={!valid || create.isPending}>
        {uk.experiments.start}
      </Button>
      {create.error && (
        <p role="alert" className="text-sm text-destructive">
          {errorText(create.error)}
        </p>
      )}
    </form>
  );
}
