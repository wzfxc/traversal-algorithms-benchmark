'use client';

import { ALGORITHM_COLORS, ALGORITHM_NAMES, uk } from '@pathfinding/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';

import { PlayerControls } from '@/components/player-controls';
import { Button } from '@/components/ui/button';
import {
  compareRoutes,
  errorText,
  fetchAnchors,
  fetchGraphs,
  fetchNearest,
  fetchNetwork,
} from '@/lib/api';
import {
  canShowNetwork,
  encodeQuery,
  offeredOn,
  pickPoint,
  toRequest,
  type MapMode,
} from '@/lib/map-state';
import { useMapStore } from '@/lib/map-store';

import { MapSettings } from './map-settings';
import { MetricsTable } from './metrics-table';
import { createViewSync } from './view-sync';

const MapView = dynamic(() => import('./map-view'), { ssr: false });

/** Take the state from the link on entry and keep the link up to date afterwards. */
function useUrlState(mode: MapMode): boolean {
  useEffect(() => {
    const write = () =>
      window.history.replaceState(null, '', `?${encodeQuery(useMapStore.getState().query)}`);
    useMapStore.getState().enter(mode, window.location.search);
    write();
    return useMapStore.subscribe((state, previous) => {
      if (state.query !== previous.query) write();
    });
  }, [mode]);
  return useMapStore((state) => state.mode === mode);
}

export function MapPage({ mode }: { mode: MapMode }) {
  const ready = useUrlState(mode);
  const query = useMapStore((state) => state.query);
  const outcomes = useMapStore((state) => state.outcomes);
  const revision = useMapStore((state) => state.revision);
  const [sync] = useState(createViewSync);
  // Set when the base map cannot be loaded: then the roads are drawn as the only content.
  const [offline, setOffline] = useState(false);
  const goOffline = useCallback(() => setOffline(true), []);

  const graphs = useQuery({ queryKey: ['graphs'], queryFn: fetchGraphs, staleTime: Infinity });
  const graph = graphs.data?.find((g) => g.id === query.graphId && offeredOn(mode, g.kind));
  const showNetwork =
    graph !== undefined && canShowNetwork(graph.kind) && (query.showNetwork || offline);

  // The data of a graph never changes while the server runs: fetched once, then cached.
  const vertices = useQuery({
    queryKey: ['vertices', graph?.id],
    queryFn: () => fetchNetwork(graph!.id, false),
    enabled: ready && graph !== undefined,
    staleTime: Infinity,
  });
  const roads = useQuery({
    queryKey: ['roads', graph?.id],
    queryFn: () => fetchNetwork(graph!.id, true),
    enabled: ready && showNetwork,
    staleTime: Infinity,
  });
  const anchors = useQuery({
    queryKey: ['anchors', graph?.id],
    queryFn: () => fetchAnchors(graph!.id),
    enabled: ready && graph !== undefined,
    staleTime: Infinity,
  });

  // A link may name a graph this page does not offer, or vertices the graph does not have.
  useEffect(() => {
    if (!ready || !graphs.data) return;
    if (!graph) {
      const fallback = graphs.data.find((g) => offeredOn(mode, g.kind));
      if (fallback) {
        useMapStore.getState().change({ graphId: fallback.id, source: null, target: null });
      }
      return;
    }
    const outside = (vertex: number | null) => vertex !== null && vertex >= graph.nodes;
    if (outside(query.source) || outside(query.target)) {
      useMapStore.getState().change({ source: null, target: null });
    }
  }, [ready, graphs.data, graph, mode, query.source, query.target]);

  const search = useMutation({
    mutationFn: async (asked: number) => {
      const { query } = useMapStore.getState();
      const results = await compareRoutes(
        toRequest({ ...query, source: query.source!, target: query.target! }),
      );
      return { asked, results };
    },
    onSuccess: ({ asked, results }) => useMapStore.getState().setOutcomes(asked, results),
  });
  const pick = useMutation({
    mutationFn: async ({ lat, lon }: { lat: number; lon: number }) => {
      const asked = useMapStore.getState().query.graphId;
      return { asked, vertex: await fetchNearest(asked, lat, lon) };
    },
    onSuccess: ({ asked, vertex }) => {
      const { query, change } = useMapStore.getState();
      if (query.graphId === asked) change(pickPoint(query, vertex));
    },
  });
  const { mutate: snap } = pick;
  const onPick = useCallback((lat: number, lon: number) => snap({ lat, lon }), [snap]);
  const { reset } = search;
  useEffect(() => reset(), [revision, reset]);

  const complete = query.source !== null && query.target !== null;
  const loading = vertices.isFetching || roads.isFetching;
  const error = graphs.error ?? vertices.error ?? roads.error ?? search.error ?? pick.error;
  const several = query.algorithms.length > 1;
  // Sized to the window, so that two rows of maps and the table of metrics fit together.
  const height = query.algorithms.length > 2 ? 'h-[max(220px,calc((100vh-390px)/2))]' : 'h-[600px]';

  return (
    <div className="flex gap-6">
      <MapSettings mode={mode} graphs={graphs.data ?? []} anchors={anchors.data ?? []} />
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-4">
          <Button
            onClick={() => search.mutate(revision)}
            disabled={!complete || !vertices.data || search.isPending}
          >
            {search.isPending ? uk.grid.running : uk.grid.run}
          </Button>
          <div className="min-w-0 flex-1">
            <PlayerControls useStore={useMapStore} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground" role="status">
          {loading
            ? uk.map.loadingGraph
            : query.source === null
              ? uk.map.pickStart
              : query.target === null
                ? uk.map.pickGoal
                : ' '}
        </p>
        {offline && (
          <p className="text-xs text-muted-foreground" role="status" data-testid="offline-note">
            {uk.map.offlineNote}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            <strong>{uk.errors.title}.</strong> {errorText(error)}
          </p>
        )}

        {graph && (
          <div className={`grid gap-3 ${several ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {query.algorithms.map((algorithm) => (
              <figure key={algorithm} className="min-w-0 space-y-1">
                <figcaption className="flex items-center gap-2 text-sm font-medium">
                  <span
                    className="size-3 shrink-0 rounded-full"
                    style={{ background: ALGORITHM_COLORS[algorithm] }}
                  />
                  {ALGORITHM_NAMES[algorithm]}
                </figcaption>
                <div className={height}>
                  <MapView
                    algorithm={algorithm}
                    graph={graph}
                    vertices={vertices.data?.vertices}
                    roads={showNetwork ? roads.data?.lines : undefined}
                    sync={sync}
                    offline={offline}
                    onOffline={goOffline}
                    onPick={onPick}
                  />
                </div>
              </figure>
            ))}
          </div>
        )}
        {query.algorithms.some((id) => id.startsWith('bi')) && (
          <p className="text-xs text-muted-foreground">{uk.map.backward}</p>
        )}
        {outcomes.length > 0 && <MetricsTable outcomes={outcomes} />}
      </div>
    </div>
  );
}
