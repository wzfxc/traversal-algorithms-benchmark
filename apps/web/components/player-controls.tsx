'use client';

import { uk } from '@pathfinding/shared';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { SPEEDS, type PlayerAction, type PlayerState } from '@/lib/playback';

interface PlayerSlice {
  player: PlayerState;
  dispatch(action: PlayerAction): void;
}

/** The controls of one player; `useStore` is the hook of the store that owns it. */
export function PlayerControls({
  useStore,
}: {
  useStore: <T>(selector: (state: PlayerSlice) => T) => T;
}) {
  const { position, total, playing, speed } = useStore((state) => state.player);
  const dispatch = useStore((state) => state.dispatch);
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
          className="min-w-28 whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground"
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
