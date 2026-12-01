import type { SearchOptions, Trace } from '@pathfinding/shared';

export const DEFAULT_MAX_TRACE_EVENTS = 200_000;

/**
 * Collects `[type, node, prev]` events. With a limit it keeps every `stride`-th event and
 * doubles the stride whenever the buffer fills up, so the sample stays uniform although the
 * total number of events is not known in advance.
 */
export class TraceRecorder {
  private events = new Int32Array(3 * 1024);
  private stored = 0;
  private total = 0;
  private stride = 1;

  constructor(private readonly limit = Infinity) {}

  record(type: number, node: number, prev: number): void {
    if (this.total++ % this.stride !== 0) return;
    if (this.stored === this.limit) {
      this.halve();
      if ((this.total - 1) % this.stride !== 0) return;
    }
    let at = 3 * this.stored;
    if (at === this.events.length) {
      const grown = new Int32Array(2 * at);
      grown.set(this.events);
      this.events = grown;
    }
    this.events[at++] = type;
    this.events[at++] = node;
    this.events[at] = prev;
    this.stored++;
  }

  finish(): Trace {
    return {
      events: this.events.slice(0, 3 * this.stored),
      totalEvents: this.total,
      stride: this.stride,
    };
  }

  /** Keep the events at even positions: those whose number is a multiple of the new stride. */
  private halve(): void {
    const kept = Math.ceil(this.stored / 2);
    for (let i = 1; i < kept; i++) {
      this.events.copyWithin(3 * i, 6 * i, 6 * i + 3);
    }
    this.stored = kept;
    this.stride *= 2;
  }
}

/** `null` without tracing: searches then only test one reference per event. */
export function createRecorder(options: SearchOptions): TraceRecorder | null {
  const mode = options.trace ?? 'none';
  if (mode === 'none') return null;
  if (mode === 'full') return new TraceRecorder();
  const limit = options.maxTraceEvents ?? DEFAULT_MAX_TRACE_EVENTS;
  if (!(Number.isInteger(limit) && limit >= 2)) {
    throw new RangeError('maxTraceEvents must be an integer of at least 2');
  }
  return new TraceRecorder(limit);
}
