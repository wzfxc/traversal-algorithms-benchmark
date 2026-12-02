import { describe, expect, it } from 'vitest';

import { breakEven, latestSeries, toCsv, toMarkdown } from './figures-format';

describe('figures format', () => {
  it('writes CSV with a byte order mark and quotes what needs it', () => {
    const csv = toCsv(
      ['a', 'b'],
      [
        ['x,y', 1.5],
        ['say "hi"', null],
      ],
    );
    expect(csv).toBe('﻿a,b\n"x,y",1.5\n"say ""hi""",\n');
  });

  it('writes Markdown with right-aligned numbers and escaped bars', () => {
    expect(toMarkdown(['Назва', 'N'], [['a|b', '1']])).toBe(
      '| Назва | N |\n| --- | ---: |\n| a\\|b | 1 |',
    );
  });

  it('finds after how many queries ALT pays for its landmarks', () => {
    expect(breakEven(1000, 1.5, 0.5)).toBe(1000);
    expect(breakEven(10, 1, 0.4)).toBe(17);
    expect(breakEven(1000, 0.5, 0.5)).toBeNull();
    expect(breakEven(1000, 0.5, 0.9)).toBeNull();
  });

  it('keeps only the newest series of preprocessing builds', () => {
    const build = (ms: number, warmup = false) => ({ ms, warmup });
    expect(latestSeries([build(9, true), build(8), build(7, true), build(5), build(6)])).toEqual([
      5, 6,
    ]);
    // A series interrupted after its warm-up does not hide the complete one before it.
    expect(latestSeries([build(9, true), build(8), build(7, true)])).toEqual([8]);
    // Rows recorded before warm-up builds were marked form one series.
    expect(latestSeries([build(3), build(4)])).toEqual([3, 4]);
    expect(latestSeries([])).toEqual([]);
  });
});
