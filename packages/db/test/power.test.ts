import type { Environment, Power } from '@pathfinding/shared';
import { describe, expect, it } from 'vitest';

import { powerDiffers } from '../src/power';

const ac: Power = { source: 'ac', plan: 'balanced' };
const session = (power: Power, powerAtEnd?: Power) => ({ power, powerAtEnd }) as Environment;

describe('powerDiffers', () => {
  it('is false while source and plan stay', () => {
    expect(powerDiffers([])).toBe(false);
    expect(powerDiffers([session(ac, ac), session(ac), session(ac, { ...ac })])).toBe(false);
  });

  it('notices a change within a session and between sessions', () => {
    const battery: Power = { ...ac, source: 'battery' };
    expect(powerDiffers([session(ac, battery)])).toBe(true);
    expect(powerDiffers([session(ac, { ...ac, plan: 'saver' })])).toBe(true);
    expect(powerDiffers([session(ac, { ...ac, mode: 'best-efficiency' })])).toBe(true);
    expect(powerDiffers([session(ac, ac), session(battery, battery)])).toBe(true);
  });
});
