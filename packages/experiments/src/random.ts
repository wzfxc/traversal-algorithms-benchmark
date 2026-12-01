/** Seeded randomness: every choice of an experiment can be repeated from its seed. */
import { mulberry32 } from '@pathfinding/shared';

/**
 * A generator of its own for every purpose (`pairs`, `order`, ...), so that, say, a longer
 * warm-up or another list of graphs does not change the pairs. The parts are hashed with FNV-1a.
 */
export function randomFor(seed: number, ...parts: (string | number)[]): () => number {
  let hash = 0x811c9dc5;
  for (const character of [seed, ...parts].join('/')) {
    hash ^= character.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193);
  }
  return mulberry32(hash >>> 0);
}

/** A shuffled copy (Fisher-Yates). */
export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}
