import type { RouteResult } from '@pathfinding/shared';
import { create } from 'zustand';

import { decodeQuery, defaultQuery, type MapMode, type MapQuery } from './map-state';
import {
  initialPlayer,
  playerReducer,
  speedFor,
  type PlayerAction,
  type PlayerState,
} from './playback';

export interface MapOutcome {
  result: RouteResult;
  /** `[type, node, prev]` triples. */
  events: Int32Array;
}

interface MapStore {
  /** The page whose link the state was taken from; `null` before the first one. */
  mode: MapMode | null;
  query: MapQuery;
  /** In the order of `query.algorithms`; cleared by every change of the question. */
  outcomes: MapOutcome[];
  revision: number;
  player: PlayerState;
  /** Open a page: its state comes from its link, nothing is carried over from another one. */
  enter(mode: MapMode, search: string): void;
  change(query: Partial<MapQuery>): void;
  setOutcomes(revision: number, outcomes: MapOutcome[]): void;
  dispatch(action: PlayerAction): void;
}

export const useMapStore = create<MapStore>()((set) => ({
  mode: null,
  query: defaultQuery('region'),
  outcomes: [],
  revision: 0,
  player: initialPlayer,
  enter: (mode, search) =>
    set((state) => ({
      mode,
      query: decodeQuery(search, mode),
      outcomes: [],
      revision: state.revision + 1,
      player: playerReducer(state.player, { type: 'load', total: 0 }),
    })),
  change: (changes) =>
    set((state) => {
      const query = { ...state.query, ...changes };
      const names = Object.keys(changes) as (keyof MapQuery)[];
      const same = names.every((name) => state.query[name] === query[name]);
      if (same) return state;
      // Drawing the network or not does not change the question.
      if (names.every((name) => name === 'showNetwork')) return { query };
      return {
        query,
        outcomes: [],
        revision: state.revision + 1,
        player: playerReducer(state.player, { type: 'load', total: 0 }),
      };
    }),
  setOutcomes: (revision, outcomes) =>
    set((state) => {
      if (revision !== state.revision) return state;
      const total = Math.max(0, ...outcomes.map((o) => o.events.length / 3));
      const loaded = playerReducer(state.player, { type: 'load', total });
      return { outcomes, player: { ...loaded, speed: speedFor(total) } };
    }),
  dispatch: (action) =>
    set((state) => {
      const player = playerReducer(state.player, action);
      return player === state.player ? state : { player };
    }),
}));
