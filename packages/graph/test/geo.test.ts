import { describe, expect, it } from 'vitest';

import { EARTH_RADIUS_M, equirectangular, haversine, NearestNodeIndex } from '../src';

describe('distances', () => {
  const degree = (EARTH_RADIUS_M * Math.PI) / 180;

  it('measures one degree of latitude', () => {
    expect(haversine(49, 30, 50, 30)).toBeCloseTo(degree, 6);
    expect(equirectangular(49, 30, 50, 30)).toBeCloseTo(degree, 6);
  });

  it('agree closely at city scale', () => {
    const exact = haversine(50.4, 30.4, 50.5, 30.65);
    expect(Math.abs(equirectangular(50.4, 30.4, 50.5, 30.65) - exact)).toBeLessThan(exact * 1e-5);
  });
});

describe('NearestNodeIndex', () => {
  /** Deterministic pseudo-random numbers in [0, 1). */
  const random = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

  it('agrees with a linear scan', () => {
    const next = random(42);
    const n = 2000;
    // Coordinates are rounded so that there are plenty of ties along both axes.
    const lat = Float64Array.from({ length: n }, () => 50 + Math.round(next() * 100) / 1000);
    const lon = Float64Array.from({ length: n }, () => 30 + Math.round(next() * 100) / 1000);
    const index = new NearestNodeIndex({ n, lat, lon });
    const scale = Math.cos((lat.reduce((a, b) => a + b) / n) * (Math.PI / 180));
    const distance = (v: number, y: number, x: number) =>
      ((lon[v]! - x) * scale) ** 2 + (lat[v]! - y) ** 2;

    for (let i = 0; i < 500; i++) {
      const y = 49.98 + next() * 0.14;
      const x = 29.98 + next() * 0.14;
      let best = Infinity;
      for (let v = 0; v < n; v++) best = Math.min(best, distance(v, y, x));
      expect(distance(index.nearest(y, x), y, x)).toBeCloseTo(best, 12);
    }
  });

  it('returns -1 for an empty graph', () => {
    const empty = new Float64Array(0);
    expect(new NearestNodeIndex({ n: 0, lat: empty, lon: empty }).nearest(50, 30)).toBe(-1);
  });
});
