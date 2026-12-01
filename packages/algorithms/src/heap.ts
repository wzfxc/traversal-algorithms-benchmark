/**
 * Binary min-heap of (key, item) pairs in typed arrays.
 *
 * There is no decrease-key: an item is pushed again with its better key and the outdated entry
 * is skipped when it surfaces (lazy deletion). This is simpler and usually faster on road
 * networks than keeping the position of every item.
 *
 * Complexity: `push` and `pop` take O(log size).
 * Source: Cormen et al., Introduction to Algorithms, ch. 6.
 */
export class BinaryHeap {
  size = 0;
  private keys: Float64Array;
  private items: Int32Array;

  constructor(capacity = 1024) {
    this.keys = new Float64Array(Math.max(capacity, 1));
    this.items = new Int32Array(Math.max(capacity, 1));
  }

  /** Key of the entry that `pop` would return; the heap must not be empty. */
  get minKey(): number {
    return this.keys[0]!;
  }

  /** Item of that entry. */
  get minItem(): number {
    return this.items[0]!;
  }

  clear(): void {
    this.size = 0;
  }

  push(key: number, item: number): void {
    if (this.size === this.keys.length) this.grow();
    const keys = this.keys;
    const items = this.items;
    // Move the hole up until the parent is not larger.
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      keys[i] = keys[parent]!;
      items[i] = items[parent]!;
      i = parent;
    }
    keys[i] = key;
    items[i] = item;
  }

  /** Remove the item with the smallest key and return it. The heap must not be empty. */
  pop(): number {
    const keys = this.keys;
    const items = this.items;
    const top = items[0]!;
    const size = --this.size;
    const key = keys[size]!;
    const item = items[size]!;
    // Move the hole down until both children are not smaller than the last entry.
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= size) break;
      if (child + 1 < size && keys[child + 1]! < keys[child]!) child++;
      if (keys[child]! >= key) break;
      keys[i] = keys[child]!;
      items[i] = items[child]!;
      i = child;
    }
    keys[i] = key;
    items[i] = item;
    return top;
  }

  private grow(): void {
    const keys = new Float64Array(this.keys.length * 2);
    const items = new Int32Array(this.items.length * 2);
    keys.set(this.keys);
    items.set(this.items);
    this.keys = keys;
    this.items = items;
  }
}
