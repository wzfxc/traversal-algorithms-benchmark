/**
 * The map without its base layer. OpenFreeMap needs the internet; without it (a defence in a hall
 * with no network) the page shows a plain background with the boundary of the graph and the roads.
 */
import type { StyleSpecification } from 'maplibre-gl';

/** A style that needs no request at all. */
export const FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e7e5e4' } }],
};

/** How long the base style may take to load before the map is shown without it. */
export const STYLE_TIMEOUT_MS = 15_000;

/** The outline of a bounding box `[west, south, east, north]` as a closed path. */
export function boundaryPath([west, south, east, north]: readonly number[]): [number, number][] {
  return [
    [west!, south!],
    [east!, south!],
    [east!, north!],
    [west!, north!],
    [west!, south!],
  ];
}
