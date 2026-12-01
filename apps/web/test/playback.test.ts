import { createGrid } from '@pathfinding/grid';
import { TRACE_EVENT } from '@pathfinding/shared';
import { describe, expect, it } from 'vitest';

import { ALGORITHMS } from '../../../packages/algorithms/src';
import { CELL, initialPlayer, playerReducer, TraceTrack, type PlayerAction } from '../lib/playback';

const { frontier, expanded } = TRACE_EVENT;
const events = Int32Array.of(
  ...[frontier, 0, -1],
  ...[expanded, 0, -1],
  ...[frontier, 1, 0],
  ...[expanded, 1, 0],
  // An expanded cell pushed again stays expanded on screen.
  ...[frontier, 0, 1],
);

describe('TraceTrack', () => {
  it('applies events up to a position, forwards and backwards', () => {
    const track = new TraceTrack(events, 3);
    expect(track.length).toBe(5);
    const at = (position: number) => {
      track.seek(position);
      return [...track.cells];
    };
    expect(at(1)).toEqual([CELL.frontier, 0, 0]);
    expect(at(3)).toEqual([CELL.expanded, CELL.frontier, 0]);
    expect(at(99)).toEqual([CELL.expanded, CELL.expanded, 0]);
    expect(at(2)).toEqual([CELL.expanded, 0, 0]);
    expect(at(-5)).toEqual([0, 0, 0]);
    expect([track.done(4), track.done(5), track.done(6)]).toEqual([false, true, true]);
  });

  it('shows exactly the expanded cells of a real search at its end', () => {
    const grid = createGrid({ width: 12, height: 9 });
    const result = ALGORITHMS.astar.search(grid, 0, grid.n - 1, {
      metric: 'length',
      trace: 'full',
    });
    const track = new TraceTrack(result.trace!.events, grid.n);
    track.seek(track.length);
    expect(track.cells.filter((c) => c === CELL.expanded).length).toBe(result.stats.expanded);
    // Stepping one event at a time ends in the same picture as jumping there.
    const stepped = new TraceTrack(result.trace!.events, grid.n);
    for (let position = 0; position <= stepped.length; position++) stepped.seek(position);
    expect(stepped.cells).toEqual(track.cells);
  });

  it('handles an empty trace', () => {
    const track = new TraceTrack(new Int32Array(0), 2);
    track.seek(10);
    expect([track.length, track.done(0), ...track.cells]).toEqual([0, true, 0, 0]);
  });
});

describe('player', () => {
  const run = (...actions: PlayerAction[]) => actions.reduce(playerReducer, initialPlayer);
  const load: PlayerAction = { type: 'load', total: 12 };

  it('starts playing a new result and stops at the end', () => {
    expect(run(load)).toMatchObject({ position: 0, total: 12, playing: true });
    expect(run(load, { type: 'tick' })).toMatchObject({ position: 5, playing: true });
    const finished = run(load, { type: 'tick' }, { type: 'tick' }, { type: 'tick' });
    expect(finished).toMatchObject({ position: 12, playing: false });
    expect(playerReducer(finished, { type: 'tick' })).toBe(finished);
  });

  it('pauses, steps and seeks within the bounds', () => {
    expect(run(load, { type: 'pause' }, { type: 'tick' }).position).toBe(0);
    expect(run(load, { type: 'step', by: -1 }).position).toBe(0);
    expect(run(load, { type: 'step', by: 1 }, { type: 'step', by: 1 }).position).toBe(2);
    expect(run(load, { type: 'seek', position: 99 })).toMatchObject({
      position: 12,
      playing: false,
    });
  });

  it('jumps to the result and replays from the start', () => {
    const finished = run(load, { type: 'finish' });
    expect(finished).toMatchObject({ position: 12, playing: false });
    expect(playerReducer(finished, { type: 'play' })).toMatchObject({ position: 0, playing: true });
  });

  it('keeps the speed across results and does not play an empty one', () => {
    const state = run({ type: 'speed', speed: 50 }, load, { type: 'tick' });
    expect(state.position).toBe(12);
    expect(playerReducer(state, { type: 'load', total: 0 })).toMatchObject({
      speed: 50,
      playing: false,
    });
    expect(run({ type: 'play' }).playing).toBe(false);
  });
});
