'use client';

import { uk } from '@pathfinding/shared';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { useGridStore } from '@/lib/store';

/** Speeds offered by the slider, events per frame. */
const SPEEDS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

export function PlayerControls() {
  const { position, total, playing, speed } = useGridStore((state) => state.player);
  const dispatch = useGridStore((state) => state.dispatch);
  const disabled = total === 0;

  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function advance() {
      dispatch({ type: 'tick' });
      frame = requestAnimationFrame(advance);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, dispatch]);

  const button = (label: string, icon: ReactNode, onClick: () => void) => (
    <Button
      variant="outline"
      size="icon"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {icon}
    </Button>
  );

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex gap-1">
        {button(uk.player.restart, <RotateCcw />, () => dispatch({ type: 'seek', position: 0 }))}
        {button(uk.player.stepBack, <ChevronLeft />, () => dispatch({ type: 'step', by: -1 }))}
        {button(playing ? uk.player.pause : uk.player.play, playing ? <Pause /> : <Play />, () =>
          dispatch({ type: playing ? 'pause' : 'play' }),
        )}
        {button(uk.player.stepForward, <ChevronRight />, () => dispatch({ type: 'step', by: 1 }))}
        {button(uk.player.result, <SkipForward />, () => dispatch({ type: 'finish' }))}
      </div>
      <div className="flex min-w-64 flex-1 items-center gap-2">
        <Slider
          aria-label={uk.player.progress}
          min={0}
          max={Math.max(total, 1)}
          value={[position]}
          disabled={disabled}
          onValueChange={([value]) => dispatch({ type: 'seek', position: value! })}
        />
        <span
          className="w-28 text-right text-xs tabular-nums text-muted-foreground"
          data-testid="progress"
        >
          {position} / {total}
        </span>
      </div>
      <label className="flex items-center gap-2 text-sm">
        {uk.player.speed}
        <Slider
          aria-label={uk.player.speed}
          className="w-32"
          min={0}
          max={SPEEDS.length - 1}
          value={[Math.max(0, SPEEDS.indexOf(speed))]}
          onValueChange={([index]) => dispatch({ type: 'speed', speed: SPEEDS[index!]! })}
        />
        <span className="w-10 tabular-nums">{speed}</span>
      </label>
    </div>
  );
}
