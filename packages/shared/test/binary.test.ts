import { describe, expect, it } from 'vitest';

import {
  decodeEnvelope,
  decodeNetwork,
  encodeEnvelope,
  encodeNetwork,
  packBits,
  unpackBits,
} from '../src';

/** The same bytes starting at an odd address, as a slice of a larger buffer would. */
const shifted = (bytes: Uint8Array) => {
  const copy = new Uint8Array(bytes.length + 1);
  copy.set(bytes, 1);
  return copy.subarray(1);
};

describe('trace envelope', () => {
  it.each(['', 'a', 'ab', 'abc', 'Копичинці'])('round trips with the text "%s"', (name) => {
    const bytes = encodeEnvelope({ name }, [Int32Array.of(1, -1), Int32Array.of(7)]);
    for (const input of [bytes, shifted(bytes)]) {
      const { body, data } = decodeEnvelope<{ name: string }>(input);
      expect(body).toEqual({ name });
      expect([...data]).toEqual([1, -1, 7]);
    }
  });

  it('rejects other data', () => {
    expect(() => decodeEnvelope(new Uint8Array(16))).toThrow(/envelope/);
  });
});

describe('network format', () => {
  const vertices = Float32Array.of(30, 50, 31, 51);

  it('round trips with and without roads', () => {
    expect(decodeNetwork(encodeNetwork({ vertices }))).toEqual({ vertices });
    const network = {
      vertices,
      lines: { starts: Uint32Array.of(0, 2), points: Float32Array.of(30, 50, 31, 51) },
    };
    expect(decodeNetwork(shifted(encodeNetwork(network)))).toEqual(network);
  });

  it('rejects other data', () => {
    expect(() => decodeNetwork(new Uint8Array(16))).toThrow(/network/);
  });
});

describe('packed cells', () => {
  it('round trip, least significant bit first', () => {
    const cells = Uint8Array.of(1, 0, 0, 0, 0, 0, 0, 0, 0, 1);
    expect([...packBits(cells)]).toEqual([1, 2]);
    expect(unpackBits(packBits(cells), 10)).toEqual(cells);
    expect(() => unpackBits(Uint8Array.of(1), 10)).toThrow(RangeError);
  });
});
