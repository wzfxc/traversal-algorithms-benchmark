import { describe, expect, it } from 'vitest';

import { boundaryPath, FALLBACK_STYLE } from '../lib/map-offline';
import { isDark, nextChoice, parseChoice, THEME_KEY, THEME_SCRIPT } from '../lib/theme';

describe('theme', () => {
  it('cycles system, light, dark', () => {
    expect(nextChoice('system')).toBe('light');
    expect(nextChoice('light')).toBe('dark');
    expect(nextChoice('dark')).toBe('system');
  });

  it('takes the system preference only when nothing was chosen', () => {
    expect([isDark('system', true), isDark('system', false)]).toEqual([true, false]);
    expect([isDark('light', true), isDark('dark', false)]).toEqual([false, true]);
  });

  it('ignores garbage in the storage', () => {
    expect([parseChoice('dark'), parseChoice('blue'), parseChoice(null)]).toEqual([
      'dark',
      'system',
      'system',
    ]);
  });

  it('has a script that sets the same attribute before the first paint', () => {
    const root: { dataset: Record<string, string> } = { dataset: {} };
    const storage = { getItem: (key: string) => (key === THEME_KEY ? 'dark' : null) };
    new Function('localStorage', 'document', THEME_SCRIPT)(storage, { documentElement: root });
    expect(root.dataset.theme).toBe('dark');
    const none: { dataset: Record<string, string> } = { dataset: {} };
    new Function('localStorage', 'document', THEME_SCRIPT)(
      { getItem: () => 'blue' },
      { documentElement: none },
    );
    expect(none.dataset.theme).toBeUndefined();
  });
});

describe('map without a base layer', () => {
  it('has a style that needs no network', () => {
    expect(FALLBACK_STYLE.sources).toEqual({});
    expect(FALLBACK_STYLE.layers.map((l) => l.type)).toEqual(['background']);
  });

  it('closes the boundary of a bounding box', () => {
    const path = boundaryPath([22, 44, 40, 52]);
    expect(path).toHaveLength(5);
    expect(path[0]).toEqual(path[4]);
    expect(path[2]).toEqual([40, 52]);
  });
});
