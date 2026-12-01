'use client';

import { ALGORITHM_COLORS, ALGORITHM_NAMES, uk, type AlgorithmId } from '@pathfinding/shared';
import { useEffect, useRef, type PointerEvent } from 'react';

import { DARK, hexToRgb, LIGHT, paintGrid } from '@/lib/grid-image';
import { cellsBetween, moveEndpoint, paint } from '@/lib/grid-model';
import { TraceTrack } from '@/lib/playback';
import { useGridStore } from '@/lib/store';

/** Largest height of a field in CSS pixels, so that the controls and metrics stay in view. */
const MAX_HEIGHT = 560;

interface Props {
  algorithm: AlgorithmId;
  /** Share of the window height a field may take when several are shown. */
  compact: boolean;
}

/** One view of the grid: draws it with the trace of one algorithm and edits it. */
export function GridCanvas({ algorithm, compact }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ kind: 'paint' | 'start' | 'goal'; last: number } | null>(null);

  useEffect(() => {
    const element = canvas.current!;
    const box = container.current!;
    const context = element.getContext('2d')!;
    const image = document.createElement('canvas');
    const imageContext = image.getContext('2d')!;
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    const color = hexToRgb(ALGORITHM_COLORS[algorithm]);

    let track: TraceTrack | undefined;
    let trackedEvents: Int32Array | undefined;
    let frame = 0;

    const draw = () => {
      frame = 0;
      const { grid, player, outcomes } = useGridStore.getState();
      const current = outcomes.find((o) => o.algorithm === algorithm);
      const { width, height } = grid;

      if (current && (trackedEvents !== current.events || !track)) {
        track = new TraceTrack(current.events, width * height);
        trackedEvents = current.events;
      }
      if (!current) track = trackedEvents = undefined;
      track?.seek(player.position);

      // Device pixels per cell: whole numbers keep the cells sharp.
      const ratio = window.devicePixelRatio || 1;
      const maxHeight = compact ? MAX_HEIGHT * 0.6 : MAX_HEIGHT;
      const cell = Math.max(
        1,
        Math.floor(Math.min((box.clientWidth * ratio) / width, (maxHeight * ratio) / height)),
      );
      if (element.width !== cell * width || element.height !== cell * height) {
        element.width = cell * width;
        element.height = cell * height;
        element.style.width = `${(cell * width) / ratio}px`;
        element.style.height = `${(cell * height) / ratio}px`;
      }

      image.width = width;
      image.height = height;
      const pixels = imageContext.createImageData(width, height);
      paintGrid(
        pixels.data,
        grid,
        dark.matches ? DARK : LIGHT,
        track && {
          cells: track.cells,
          color,
          path: track.done(player.position) ? current!.result.path : undefined,
        },
      );
      imageContext.putImageData(pixels, 0, 0);
      context.imageSmoothingEnabled = false;
      context.drawImage(image, 0, 0, element.width, element.height);

      if (cell >= 8) {
        context.strokeStyle = 'rgba(128, 128, 128, 0.3)';
        context.lineWidth = 1;
        context.beginPath();
        for (let x = 0; x <= width; x++) {
          context.moveTo(x * cell + 0.5, 0);
          context.lineTo(x * cell + 0.5, element.height);
        }
        for (let y = 0; y <= height; y++) {
          context.moveTo(0, y * cell + 0.5);
          context.lineTo(element.width, y * cell + 0.5);
        }
        context.stroke();
      }

      // Start is a green disc, goal a red square: told apart by shape as well as color.
      const radius = Math.max(cell * 0.4, 4 * ratio);
      const centre = (vertex: number) =>
        [((vertex % width) + 0.5) * cell, (Math.floor(vertex / width) + 0.5) * cell] as const;
      context.strokeStyle = 'white';
      context.lineWidth = Math.max(1, ratio);
      context.fillStyle = '#16a34a';
      context.beginPath();
      context.arc(...centre(grid.start), radius, 0, 2 * Math.PI);
      context.fill();
      context.stroke();
      const [x, y] = centre(grid.goal);
      context.fillStyle = '#dc2626';
      context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      context.strokeRect(x - radius, y - radius, 2 * radius, 2 * radius);
    };

    const schedule = () => {
      frame ||= requestAnimationFrame(draw);
    };
    // The canvas follows the store directly, without rendering React on every frame.
    const unsubscribe = useGridStore.subscribe(schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(box);
    dark.addEventListener('change', schedule);
    schedule();
    return () => {
      unsubscribe();
      observer.disconnect();
      dark.removeEventListener('change', schedule);
      cancelAnimationFrame(frame);
    };
  }, [algorithm, compact]);

  const cellAt = (event: PointerEvent<HTMLCanvasElement>): number => {
    const { width, height } = useGridStore.getState().grid;
    const bounds = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number, size: number) => Math.max(0, Math.min(size - 1, value));
    const col = clamp(Math.floor(((event.clientX - bounds.left) / bounds.width) * width), width);
    const row = clamp(Math.floor(((event.clientY - bounds.top) / bounds.height) * height), height);
    return row * width + col;
  };

  const apply = (cell: number) => {
    const current = stroke.current;
    if (!current) return;
    const { setGrid, tool } = useGridStore.getState();
    if (current.kind === 'paint') {
      setGrid((grid) => paint(grid, cellsBetween(grid.width, current.last, cell), tool));
    } else {
      const { kind } = current;
      setGrid((grid) => moveEndpoint(grid, kind, cell));
    }
    current.last = cell;
  };

  return (
    <div ref={container} className="w-full">
      <canvas
        ref={canvas}
        className="mx-auto touch-none rounded-sm border"
        role="img"
        aria-label={`${uk.grid.canvasLabel}: ${ALGORITHM_NAMES[algorithm]}`}
        data-testid={`grid-${algorithm}`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const cell = cellAt(event);
          const { grid } = useGridStore.getState();
          const kind = cell === grid.start ? 'start' : cell === grid.goal ? 'goal' : 'paint';
          stroke.current = { kind, last: cell };
          apply(cell);
        }}
        onPointerMove={(event) => {
          if (stroke.current) apply(cellAt(event));
        }}
        onPointerUp={() => (stroke.current = null)}
        onPointerCancel={() => (stroke.current = null)}
      />
    </div>
  );
}
