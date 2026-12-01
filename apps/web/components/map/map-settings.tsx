'use client';

import {
  ALGORITHM_COLORS,
  ALGORITHM_NAMES,
  algorithmsFor,
  GRAPH_KINDS,
  uk,
  type Anchor,
  type GraphSummary,
} from '@pathfinding/shared';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  canShowNetwork,
  isHeavy,
  LIMITS,
  offeredOn,
  randomPair,
  routeBetween,
  SHOWCASE_ROUTE,
  toggleAlgorithm,
  type MapHeuristic,
  type MapMode,
} from '@/lib/map-state';
import { useMapStore } from '@/lib/map-store';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

function TownSelect({
  label,
  anchors,
  vertex,
  onChange,
}: {
  label: string;
  anchors: Anchor[];
  vertex: number | null;
  onChange: (vertex: number) => void;
}) {
  const chosen = anchors.some((a) => a.vertex === vertex) ? String(vertex) : '';
  return (
    <Select value={chosen} onValueChange={(value) => value && onChange(Number(value))}>
      <SelectTrigger className="w-full" aria-label={label}>
        <span className="mr-auto flex min-w-0 items-center gap-1">
          <span className="text-muted-foreground">{label}:</span>
          <SelectValue placeholder={uk.map.chooseTown} />
        </span>
      </SelectTrigger>
      <SelectContent>
        {anchors.map((anchor) => (
          <SelectItem key={`${anchor.name}-${anchor.vertex}`} value={String(anchor.vertex)}>
            {anchor.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function MapSettings({
  mode,
  graphs,
  anchors,
}: {
  mode: MapMode;
  graphs: GraphSummary[];
  anchors: Anchor[];
}) {
  const query = useMapStore((state) => state.query);
  const change = useMapStore((state) => state.change);
  const offered = graphs.filter((g) => offeredOn(mode, g.kind));
  const graph = graphs.find((g) => g.id === query.graphId);
  const networkAllowed = graph !== undefined && canShowNetwork(graph.kind);
  const showcase =
    mode === 'national' ? routeBetween(anchors, SHOWCASE_ROUTE.from, SHOWCASE_ROUTE.to) : undefined;

  return (
    <aside className="w-72 shrink-0 space-y-5">
      <Section title={mode === 'region' ? uk.map.regionGraph : uk.map.graph}>
        <Select
          value={graph?.id ?? ''}
          onValueChange={(graphId) =>
            graphId && change({ graphId, source: null, target: null, showNetwork: false })
          }
        >
          <SelectTrigger className="w-full" aria-label={uk.map.graph}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GRAPH_KINDS.filter((kind) => offered.some((g) => g.kind === kind)).map((kind) => (
              <SelectGroup key={kind}>
                <SelectLabel>{uk.map.kinds[kind]}</SelectLabel>
                {offered
                  .filter((g) => g.kind === kind)
                  .map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.name}
                    </SelectItem>
                  ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        {graph && (
          <p className="text-xs text-muted-foreground">
            {graph.nodes.toLocaleString('uk-UA')} {uk.map.vertices}
          </p>
        )}
        {graph && isHeavy(graph.kind) && (
          <p className="text-xs text-muted-foreground" data-testid="heavy-note">
            {uk.map.heavyGraph}
          </p>
        )}
        {graph?.partial && (
          <p
            className="rounded-md border border-amber-500 p-2 text-xs"
            role="note"
            data-testid="partial-note"
          >
            <strong>
              {uk.map.partial.replace(
                '{share}',
                (100 * graph.keptRoadShare).toLocaleString('uk-UA', { maximumFractionDigits: 0 }),
              )}
            </strong>{' '}
            {graph.partialReason}
          </p>
        )}
      </Section>

      <Section title={uk.map.points}>
        <p className="text-xs text-muted-foreground">{uk.map.clickHint}</p>
        {anchors.length > 1 && (
          <>
            <TownSelect
              label={uk.map.from}
              anchors={anchors}
              vertex={query.source}
              onChange={(source) => change({ source })}
            />
            <TownSelect
              label={uk.map.to}
              anchors={anchors}
              vertex={query.target}
              onChange={(target) => change({ target })}
            />
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {showcase && (
            <Button variant="outline" size="sm" onClick={() => change(showcase)}>
              {uk.map.showcaseRoute
                .replace('{from}', SHOWCASE_ROUTE.from)
                .replace('{to}', SHOWCASE_ROUTE.to)}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={!graph}
            onClick={() => graph && change(randomPair(graph.nodes))}
          >
            {uk.map.randomPair}
          </Button>
        </div>
      </Section>

      <Section
        title={
          mode !== 'compare'
            ? uk.map.algorithm
            : `${uk.grid.algorithms} (${LIMITS.compare.min}–${LIMITS.compare.max})`
        }
      >
        <div className="grid grid-cols-2 gap-1">
          {algorithmsFor('road').map((id) => {
            const selected = query.algorithms.includes(id);
            return (
              <Button
                key={id}
                variant={selected ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={selected}
                title={uk.algorithms[id].description}
                onClick={() => change({ algorithms: toggleAlgorithm(mode, query.algorithms, id) })}
                className="h-auto min-h-8 justify-start whitespace-normal text-left"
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
      </Section>

      <Section title={uk.map.metric}>
        <ToggleGroup
          type="single"
          variant="outline"
          className="w-full"
          value={query.metric}
          onValueChange={(metric) =>
            (metric === 'length' || metric === 'time') && change({ metric })
          }
        >
          {(['length', 'time'] as const).map((metric) => (
            <ToggleGroupItem key={metric} value={metric} className="flex-1">
              {uk.map.metrics[metric]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Section>

      <Section title={uk.map.heuristic}>
        <Select
          value={query.heuristic}
          onValueChange={(value) => value && change({ heuristic: value as MapHeuristic })}
        >
          <SelectTrigger className="w-full" aria-label={uk.map.heuristic}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(uk.map.heuristics).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {query.heuristic === 'equirectangular' && (
          <p className="text-xs text-destructive">{uk.map.equirectangular}</p>
        )}
        {query.algorithms.includes('wastar') && (
          <label className="block text-sm">
            {uk.grid.weight}: <span className="tabular-nums">{query.weight.toFixed(1)}</span>
            <Slider
              className="mt-2"
              min={1}
              max={3}
              step={0.1}
              value={[query.weight]}
              onValueChange={([weight]) => change({ weight: Number(weight!.toFixed(1)) })}
            />
          </label>
        )}
      </Section>

      <section className="space-y-1">
        <label className="flex items-center justify-between text-sm">
          {uk.map.showNetwork}
          <Switch
            aria-label={uk.map.showNetwork}
            checked={networkAllowed && query.showNetwork}
            disabled={!networkAllowed}
            onCheckedChange={(showNetwork) => change({ showNetwork })}
          />
        </label>
        {graph && !networkAllowed && (
          <p className="text-xs text-muted-foreground">{uk.map.networkTooLarge}</p>
        )}
      </section>
    </aside>
  );
}
