'use client';

import {
  ALGORITHM_COLORS,
  ALGORITHM_NAMES,
  algorithmsFor,
  MAX_GRID_SIDE,
  uk,
} from '@pathfinding/shared';
import { useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  clampSide,
  emptyGrid,
  generate,
  isSupported,
  MIN_SIDE,
  type HeuristicChoice,
  type Tool,
} from '@/lib/grid-model';
import { useGridStore } from '@/lib/store';

const newSeed = () => Math.floor(Math.random() * 1_000_000);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

/** A side of the field: applied when the value is confirmed, not on every key. */
function SideInput({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (side: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== '') onCommit(clampSide(Number(draft)));
    setDraft(null);
  };
  return (
    <label className="flex flex-col text-xs text-muted-foreground">
      {label}
      <input
        type="number"
        min={MIN_SIDE}
        max={MAX_GRID_SIDE}
        value={draft ?? value}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && commit()}
        className="w-24 rounded-md border bg-background px-2 py-1 text-sm text-foreground"
      />
    </label>
  );
}

export function SettingsPanel() {
  const { grid, settings, algorithms, tool } = useGridStore();
  const { setGrid, setSettings, toggleAlgorithm, setTool } = useGridStore.getState();
  const [density, setDensity] = useState(0.25);
  const resize = (width: number, height: number) => {
    if (width !== grid.width || height !== grid.height) setGrid(() => emptyGrid(width, height));
  };

  return (
    <aside className="w-72 shrink-0 space-y-5">
      <Section title={`${uk.grid.algorithms} (${uk.grid.algorithmsHint})`}>
        <div className="grid grid-cols-2 gap-1">
          {algorithmsFor('grid').map((id) => (
            <Button
              key={id}
              disabled={!isSupported(id, grid, settings.diagonal)}
              variant={algorithms.includes(id) ? 'secondary' : 'outline'}
              size="sm"
              aria-pressed={algorithms.includes(id)}
              title={uk.algorithms[id].description}
              onClick={() => toggleAlgorithm(id)}
              className="h-auto min-h-8 justify-start whitespace-normal text-left"
            >
              <span
                className="size-3 shrink-0 rounded-full"
                style={{
                  background: algorithms.includes(id) ? ALGORITHM_COLORS[id] : 'transparent',
                  border: `2px solid ${ALGORITHM_COLORS[id]}`,
                }}
              />
              {ALGORITHM_NAMES[id]}
            </Button>
          ))}
        </div>
      </Section>

      {!isSupported('jps', grid, settings.diagonal) && (
        <p className="text-xs text-muted-foreground">{uk.grid.jpsUnavailable}</p>
      )}

      <Section title={uk.grid.heuristic}>
        <Select
          value={settings.heuristic}
          onValueChange={(value) => setSettings({ heuristic: value as HeuristicChoice })}
        >
          <SelectTrigger className="w-full" aria-label={uk.grid.heuristic}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(uk.grid.heuristics).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {settings.diagonal && settings.heuristic === 'manhattan' && (
          <p className="text-xs text-destructive">{uk.grid.inadmissible}</p>
        )}
        <label className="flex items-center justify-between text-sm">
          {uk.grid.diagonal}
          <Switch
            checked={settings.diagonal}
            onCheckedChange={(diagonal) => setSettings({ diagonal })}
          />
        </label>
        {algorithms.includes('wastar') && (
          <label className="block text-sm">
            {uk.grid.weight}: <span className="tabular-nums">{settings.weight.toFixed(1)}</span>
            <Slider
              className="mt-2"
              min={1}
              max={3}
              step={0.1}
              value={[settings.weight]}
              onValueChange={([weight]) => setSettings({ weight: Number(weight!.toFixed(1)) })}
            />
          </label>
        )}
      </Section>

      <Section title={uk.grid.tool}>
        <ToggleGroup
          type="single"
          variant="outline"
          className="w-full"
          value={tool}
          onValueChange={(value) => value && setTool(value as Tool)}
        >
          {Object.entries(uk.grid.tools).map(([value, label]) => (
            <ToggleGroupItem key={value} value={value} className="flex-1">
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">{uk.grid.toolHint}</p>
      </Section>

      <Section title={uk.grid.size}>
        <div className="flex gap-3">
          <SideInput
            label={uk.grid.width}
            value={grid.width}
            onCommit={(width) => resize(width, grid.height)}
          />
          <SideInput
            label={uk.grid.height}
            value={grid.height}
            onCommit={(height) => resize(grid.width, height)}
          />
        </div>
      </Section>

      <Section title={uk.grid.generate}>
        <label className="block text-xs text-muted-foreground">
          {uk.grid.density}: {Math.round(density * 100)}%
          <Slider
            className="mt-2"
            min={0.05}
            max={0.5}
            step={0.05}
            value={[density]}
            onValueChange={([value]) => setDensity(Number(value!.toFixed(2)))}
          />
        </label>
        <div className="flex flex-wrap gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setGrid((g) => generate(g, { type: 'random', density, seed: newSeed() }))
            }
          >
            {uk.grid.random}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setGrid((g) => generate(g, { type: 'maze', seed: newSeed() }))}
          >
            {uk.grid.maze}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setGrid((g) => emptyGrid(g.width, g.height))}
          >
            {uk.grid.clear}
          </Button>
        </div>
      </Section>
    </aside>
  );
}
