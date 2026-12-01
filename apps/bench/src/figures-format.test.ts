import { describe, expect, it } from 'vitest';

import { breakEven, toCsv, toMarkdown } from './figures-format';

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
});
