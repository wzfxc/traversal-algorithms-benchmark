/**
 * Replaying traces. A position is a number of events; every track of a comparison is advanced to
 * the same position, so the animations stay synchronized and shorter ones finish earlier.
 */
import { TRACE_EVENT } from '@pathfinding/shared';

export const CELL = { untouched: 0, frontier: 1, expanded: 2, expandedBackward: 3 } as const;

/** The state of the cells after the first `position` events of one trace. */
export class TraceTrack {
  readonly cells: Uint8Array;
  /** Number of events. */
  readonly length: number;
  private applied = 0;

  constructor(
    private readonly events: Int32Array,
    cellCount: number,
  ) {
    this.cells = new Uint8Array(cellCount);
    this.length = events.length / 3;
  }

  /** Move forwards or backwards; only moving back replays from the beginning. */
  seek(position: number): void {
    const target = Math.max(0, Math.min(position, this.length));
    if (target < this.applied) {
      this.cells.fill(CELL.untouched);
      this.applied = 0;
    }
    for (; this.applied < target; this.applied++) {
      const type = this.events[3 * this.applied]!;
      const node = this.events[3 * this.applied + 1]!;
      if (type === TRACE_EVENT.expanded) this.cells[node] = CELL.expanded;
      else if (type === TRACE_EVENT.expandedBackward) this.cells[node] = CELL.expandedBackward;
      else if (type === TRACE_EVENT.frontier && this.cells[node]! < CELL.expanded) {
        this.cells[node] = CELL.frontier;
      } // the meeting point is marked by the expansions already
    }
  }

  done(position: number): boolean {
    return position >= this.length;
  }
}

export interface PlayerState {
  position: number;
  total: number;
  playing: boolean;
  /** Events per animation frame. */
  speed: number;
}

export type PlayerAction =
  | { type: 'load'; total: number }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'tick' }
  | { type: 'seek'; position: number }
  | { type: 'step'; by: number }
  | { type: 'finish' }
  | { type: 'speed'; speed: number };

/** Speeds offered by the player, events per animation frame. */
export const SPEEDS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

/** A speed at which a trace of this length plays for about eight seconds at 60 frames. */
export function speedFor(total: number): number {
  return SPEEDS.find((speed) => speed * 480 >= total) ?? SPEEDS.at(-1)!;
}

export const initialPlayer: PlayerState = { position: 0, total: 0, playing: false, speed: 5 };

export function playerReducer(state: PlayerState, action: PlayerAction): PlayerState {
  const at = (position: number) => Math.max(0, Math.min(Math.round(position), state.total));
  switch (action.type) {
    case 'load':
      return { ...state, total: action.total, position: 0, playing: action.total > 0 };
    case 'play':
      // Playing a finished animation starts it again.
      return {
        ...state,
        position: state.position >= state.total ? 0 : state.position,
        playing: state.total > 0,
      };
    case 'pause':
      return { ...state, playing: false };
    case 'tick': {
      if (!state.playing) return state;
      const position = at(state.position + state.speed);
      return { ...state, position, playing: position < state.total };
    }
    case 'seek':
      return { ...state, position: at(action.position), playing: false };
    case 'step':
      return { ...state, position: at(state.position + action.by), playing: false };
    case 'finish':
      return { ...state, position: state.total, playing: false };
    case 'speed':
      return { ...state, speed: Math.max(1, Math.round(action.speed)) };
  }
}
