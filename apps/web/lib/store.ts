/** State of the grid page. */
import { MAX_COMPARED, type AlgorithmId } from '@pathfinding/shared';
import { create } from 'zustand';

import type { SearchResponse } from './api';
import { emptyGrid, isSupported, type Grid, type SearchSettings, type Tool } from './grid-model';
import { initialPlayer, playerReducer, type PlayerAction, type PlayerState } from './playback';
import type { PageState } from './url-state';

export interface Outcome extends SearchResponse {
  algorithm: AlgorithmId;
}

export const DEFAULT_PAGE: PageState = {
  grid: emptyGrid(40, 25),
  settings: { diagonal: false, heuristic: 'auto', weight: 1.5 },
  algorithms: ['astar'],
};

interface GridStore extends PageState {
  tool: Tool;
  /** Results of the last run; cleared by every change that makes them stale. */
  outcomes: Outcome[];
  /** Counts the changes, so that a late answer to an outdated question is dropped. */
  revision: number;
  player: PlayerState;
  load(state: PageState): void;
  setGrid(change: (grid: Grid) => Grid): void;
  setSettings(change: Partial<SearchSettings>): void;
  toggleAlgorithm(id: AlgorithmId): void;
  setTool(tool: Tool): void;
  setOutcomes(revision: number, outcomes: Outcome[]): void;
  dispatch(action: PlayerAction): void;
}

/** A change of the field or the settings may take an algorithm away. */
function supported({ grid, settings, algorithms }: PageState): { algorithms: AlgorithmId[] } {
  const kept = algorithms.filter((id) => isSupported(id, grid, settings.diagonal));
  if (kept.length === algorithms.length) return { algorithms };
  return { algorithms: kept.length ? kept : DEFAULT_PAGE.algorithms };
}

export const useGridStore = create<GridStore>()((set) => {
  /** Apply a change of the question: earlier answers no longer belong to it. */
  const change = (state: GridStore, next: Partial<PageState>) => ({
    ...next,
    ...supported({ ...state, ...next }),
    outcomes: [],
    revision: state.revision + 1,
    player: playerReducer(state.player, { type: 'load', total: 0 }),
  });

  return {
    ...DEFAULT_PAGE,
    tool: 'wall',
    outcomes: [],
    revision: 0,
    player: initialPlayer,
    load: (page) => set((state) => change(state, page)),
    setGrid: (edit) =>
      set((state) => {
        const grid = edit(state.grid);
        return grid === state.grid ? state : change(state, { grid });
      }),
    setSettings: (settings) =>
      set((state) => change(state, { settings: { ...state.settings, ...settings } })),
    toggleAlgorithm: (id) =>
      set((state) => {
        const has = state.algorithms.includes(id);
        // At least one and at most four algorithms stay selected.
        if (has ? state.algorithms.length === 1 : state.algorithms.length === MAX_COMPARED) {
          return state;
        }
        const algorithms = has
          ? state.algorithms.filter((other) => other !== id)
          : [...state.algorithms, id];
        return change(state, { algorithms });
      }),
    setTool: (tool) => set({ tool }),
    setOutcomes: (revision, outcomes) =>
      set((state) => {
        if (revision !== state.revision) return state;
        const total = Math.max(0, ...outcomes.map((o) => o.events.length / 3));
        return { outcomes, player: playerReducer(state.player, { type: 'load', total }) };
      }),
    dispatch: (action) =>
      set((state) => {
        const player = playerReducer(state.player, action);
        return player === state.player ? state : { player };
      }),
  };
});
