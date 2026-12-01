'use client';

/**
 * One map with the search of one algorithm. Loaded only in the browser (`next/dynamic` with
 * `ssr: false`): both libraries need `window` and WebGL.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import { DataFilterExtension, type DataFilterExtensionProps } from '@deck.gl/extensions';
import { LineLayer, PathLayer, ScatterplotLayer } from '@deck.gl/layers';
import { MapboxOverlay } from '@deck.gl/mapbox';
import {
  ALGORITHM_COLORS,
  uk,
  type AlgorithmId,
  type GraphSummary,
  type Network,
} from '@pathfinding/shared';
import maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

import { darker, hexToRgb, PATH_COLOR } from '@/lib/grid-image';
import { useMapStore, type MapOutcome } from '@/lib/map-store';
import {
  buildTraceGeometry,
  filterRanges,
  segmentsOf,
  type TraceGeometry,
  type Tree,
} from '@/lib/map-trace';

import type { ViewSync } from './view-sync';

const STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? 'https://tiles.openfreemap.org/styles/liberty';

const lines = new DataFilterExtension({ filterSize: 1 });
const dots = new DataFilterExtension({ filterSize: 2 });

export interface MapViewProps {
  /** Which of the selected algorithms this map shows. */
  algorithm: AlgorithmId;
  graph: GraphSummary;
  /** Vertex coordinates of the graph, once loaded. */
  vertices?: Float32Array;
  /** Roads to draw, if the user asked for them. */
  roads?: Network['lines'];
  sync: ViewSync;
  onPick: (lat: number, lon: number) => void;
}

const binary = (values: Float32Array, size: number) => ({ value: values, size });

export default function MapView(props: MapViewProps) {
  const { algorithm, graph, vertices, roads, sync } = props;
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const overlay = useRef<MapboxOverlay | null>(null);
  const onPick = useRef(props.onPick);
  useEffect(() => {
    onPick.current = props.onPick;
  });

  // The map itself is created once.
  useEffect(() => {
    const created = new maplibregl.Map({
      container: container.current!,
      style: STYLE_URL,
      center: [31.2, 48.8],
      zoom: 5,
      attributionControl: { compact: false, customAttribution: uk.map.attribution },
      dragRotate: false,
      pitchWithRotate: false,
    });
    created.touchZoomRotate.disableRotation();
    created.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    const deck = new MapboxOverlay({ interleaved: false, layers: [] });
    created.addControl(deck);
    overlay.current = deck;
    created.on('click', (event) => onPick.current(event.lngLat.lat, event.lngLat.lng));
    // Missing tiles are not fatal, a style that never loads is.
    created.on('error', () => {
      if (!created.isStyleLoaded()) setFailed(true);
    });
    created.on('load', () => setFailed(false));
    const leave = sync.join(created);
    setMap(created);
    return () => {
      leave();
      overlay.current = null;
      created.remove();
    };
  }, [sync]);

  // Show the whole graph when it changes.
  const [west, south, east, north] = graph.bbox;
  useEffect(() => {
    map?.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: { top: 24, left: 24, right: 24, bottom: 56 }, animate: false },
    );
  }, [map, west, south, east, north]);

  // The layers follow the store directly, without rendering React on every frame.
  useEffect(() => {
    if (!map) return;
    const color = hexToRgb(ALGORITHM_COLORS[algorithm]);
    const network = roads && segmentsOf(roads);
    const roadData = network && {
      length: network.length,
      attributes: {
        getSourcePosition: binary(network.source, 2),
        getTargetPosition: binary(network.target, 2),
      },
    };
    // Built once per result, so that the GPU buffers are filled once.
    let built:
      | {
          outcome: MapOutcome;
          geometry: TraceGeometry;
          tree: object;
          backwardTree: object;
          frontier: object;
        }
      | undefined;
    const treeData = (tree: Tree) => ({
      length: tree.length,
      attributes: {
        getSourcePosition: binary(tree.source, 2),
        getTargetPosition: binary(tree.target, 2),
        getFilterValue: binary(tree.shownAt, 1),
      },
    });
    const prepare = (outcome: MapOutcome) => {
      if (built?.outcome === outcome) return built;
      const geometry = buildTraceGeometry(outcome.events, vertices!);
      const { tree, backwardTree, frontier } = geometry;
      built = {
        outcome,
        geometry,
        tree: treeData(tree),
        backwardTree: treeData(backwardTree),
        frontier: {
          length: frontier.length,
          attributes: {
            getPosition: binary(frontier.positions, 2),
            getFilterValue: binary(frontier.times, 2),
          },
        },
      };
      return built;
    };

    let frame = 0;
    const draw = () => {
      frame = 0;
      const { query, outcomes, player } = useMapStore.getState();
      const outcome = outcomes.find((o) => o.result.algorithm === algorithm);
      const ranges = filterRanges(player.position);
      const point = (vertex: number): [number, number] => [
        vertices![2 * vertex]!,
        vertices![2 * vertex + 1]!,
      ];
      const done = outcome && player.position >= outcome.events.length / 3;
      const data = outcome && vertices ? prepare(outcome) : undefined;

      const marker = (id: string, vertex: number | null, fill: [number, number, number]) =>
        vertex !== null &&
        vertices &&
        2 * vertex < vertices.length &&
        new ScatterplotLayer<number>({
          id,
          data: [vertex],
          getPosition: point,
          getFillColor: fill,
          getLineColor: [255, 255, 255],
          stroked: true,
          lineWidthUnits: 'pixels',
          getLineWidth: 2,
          radiusUnits: 'pixels',
          getRadius: 7,
        });

      overlay.current?.setProps({
        layers: [
          roadData &&
            new LineLayer({
              id: 'roads',
              data: roadData,
              getColor: [90, 90, 110, 90],
              getWidth: 1,
              widthUnits: 'pixels',
            }),
          data &&
            new LineLayer<unknown, DataFilterExtensionProps>({
              id: 'tree',
              data: data.tree as never,
              getColor: [...color, 220],
              getWidth: 1.5,
              widthUnits: 'pixels',
              extensions: [lines],
              filterRange: ranges.tree,
            }),
          data &&
            data.geometry.backwardTree.length > 0 &&
            new LineLayer<unknown, DataFilterExtensionProps>({
              id: 'backward-tree',
              data: data.backwardTree as never,
              getColor: [...darker(color), 220],
              getWidth: 1.5,
              widthUnits: 'pixels',
              extensions: [lines],
              filterRange: ranges.tree,
            }),
          data &&
            new ScatterplotLayer<unknown, DataFilterExtensionProps>({
              id: 'frontier',
              data: data.frontier as never,
              getFillColor: [...color, 150],
              radiusUnits: 'pixels',
              getRadius: 2,
              extensions: [dots],
              filterRange: ranges.frontier,
            }),
          done &&
            outcome.result.coordinates &&
            new PathLayer<[number, number][]>({
              id: 'path',
              data: [outcome.result.coordinates],
              getPath: (path) => path,
              getColor: [...PATH_COLOR],
              getWidth: 5,
              widthUnits: 'pixels',
              capRounded: true,
              jointRounded: true,
            }),
          marker('start', query.source, [22, 163, 74]),
          marker('goal', query.target, [220, 38, 38]),
        ],
      });
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(draw);
    };
    const unsubscribe = useMapStore.subscribe(schedule);
    schedule();
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [map, algorithm, vertices, roads]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-md border">
      <div ref={container} className="h-full w-full" data-testid={`map-${algorithm}`} />
      {failed && (
        <p className="absolute inset-x-2 top-2 rounded bg-card p-2 text-sm text-destructive">
          {uk.map.mapError}
        </p>
      )}
    </div>
  );
}
