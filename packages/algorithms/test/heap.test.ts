import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { BinaryHeap } from '../src';

describe('BinaryHeap', () => {
  it('pops in the order of the keys, like a sorted list', () => {
    // A key is pushed, `null` pops. The small start capacity makes the heap grow.
    const operations = fc.array(fc.option(fc.integer({ min: 0, max: 20 })), { maxLength: 300 });
    fc.assert(
      fc.property(operations, (sequence) => {
        const heap = new BinaryHeap(1);
        const model: number[] = [];
        const keys: number[] = [];
        const popAndCompare = () => {
          const smallest = Math.min(...model);
          expect(keys[heap.pop()]).toBe(smallest);
          model.splice(model.indexOf(smallest), 1);
        };
        for (const key of sequence) {
          if (key !== null) {
            heap.push(key, keys.length);
            keys.push(key);
            model.push(key);
          } else if (model.length > 0) {
            popAndCompare();
          }
          expect(heap.size).toBe(model.length);
        }
        while (model.length > 0) popAndCompare();
      }),
    );
  });

  it('can be cleared', () => {
    const heap = new BinaryHeap();
    heap.push(1, 1);
    heap.clear();
    heap.push(5, 7);
    expect([heap.size, heap.pop()]).toEqual([1, 7]);
  });
});
