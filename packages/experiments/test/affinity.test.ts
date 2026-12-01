import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { affinityOf, cpuListMask, performanceCores, powerState, setAffinity } from '../src';

it('reads a CPU list of Linux as a mask', () => {
  expect(cpuListMask('0-7')).toBe(0xffn);
  expect(cpuListMask('0,2-3,8')).toBe(0b100001101n);
});

describe.runIf(process.platform === 'win32')('on Windows', () => {
  it('reads the power line and the power mode', async () => {
    const power = await powerState();
    expect(['ac', 'battery']).toContain(power.source);
    expect(power.mode).toBeTruthy();
  }, 60_000);

  it('restricts a process to the performance cores, if the processor has them', async () => {
    const mask = await performanceCores();
    // Any script that stays alive; nothing is imported into it.
    const child = fork(fileURLToPath(new URL('./idle.mjs', import.meta.url)), [], {
      execArgv: [],
    });
    try {
      // Not hybrid: nothing to restrict to.
      if (mask === null) return;
      expect(BigInt(mask)).toBeGreaterThan(0n);
      await setAffinity(child.pid!, mask);
      expect(await affinityOf(child.pid!)).toBe(mask);
    } finally {
      child.kill();
    }
  }, 60_000);
});
