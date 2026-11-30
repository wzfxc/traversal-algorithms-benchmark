/** Same radius as the pipeline (OSMnx), so straight lines never exceed edge lengths. */
export const EARTH_RADIUS_M = 6_371_009;

const RAD = Math.PI / 180;

/** Great-circle distance in metres between two points given in degrees. */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const sinLat = Math.sin(((lat2 - lat1) * RAD) / 2);
  const sinLon = Math.sin(((lon2 - lon1) * RAD) / 2);
  const h = sinLat * sinLat + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/**
 * Faster flat-Earth approximation of the same distance, accurate for short distances.
 * It can slightly exceed `haversine`, so on its own it is not a proven lower bound.
 */
export function equirectangular(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const x = (lon2 - lon1) * RAD * Math.cos(((lat1 + lat2) / 2) * RAD);
  const y = (lat2 - lat1) * RAD;
  return EARTH_RADIUS_M * Math.sqrt(x * x + y * y);
}
