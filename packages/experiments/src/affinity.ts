/**
 * Hybrid processors have fast performance cores and slow efficiency cores, and the scheduler
 * moves threads between them. Measured on the P-cores only, times repeat far better
 * (docs/measurements/isolation.md). Affinity is a bit mask of logical processors.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function powershell(script: string): Promise<string> {
  const { stdout } = await run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { timeout: 30_000, windowsHide: true },
  );
  return stdout.trim();
}

/**
 * Asks Windows for the efficiency class of every core: the P-cores are those of the highest
 * class. Prints their mask in decimal, or 0 if all cores are alike. One processor group.
 */
const WINDOWS_CORES = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Cores {
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool GetLogicalProcessorInformationEx(int relation, IntPtr buffer, ref uint length);
  public static ulong Performance() {
    uint length = 0;
    GetLogicalProcessorInformationEx(0, IntPtr.Zero, ref length);
    IntPtr buffer = Marshal.AllocHGlobal((int)length);
    try {
      if (!GetLogicalProcessorInformationEx(0, buffer, ref length)) return 0;
      int lowest = 255, highest = -1;
      ulong mask = 0;
      for (int at = 0; at < length; at += Marshal.ReadInt32(buffer, at + 4)) {
        int efficiency = Marshal.ReadByte(buffer, at + 9);
        ulong cpus = (ulong)Marshal.ReadInt64(buffer, at + 32);
        if (efficiency > highest) { highest = efficiency; mask = 0; }
        if (efficiency == highest) mask |= cpus;
        if (efficiency < lowest) lowest = efficiency;
      }
      return lowest == highest ? 0 : mask;
    } finally { Marshal.FreeHGlobal(buffer); }
  }
}
'@
[Cores]::Performance()
`;

/** `"0-7,12"` of Linux sysfs as a mask. */
export function cpuListMask(list: string): bigint {
  let mask = 0n;
  for (const part of list.trim().split(',')) {
    const [from, to = from] = part.split('-').map(Number);
    for (let cpu = from!; cpu <= to!; cpu++) mask |= 1n << BigInt(cpu);
  }
  return mask;
}

let found: Promise<string | null> | undefined;

/**
 * The mask of the performance cores, like `0xff`; `null` if the processor is not hybrid or the
 * system cannot tell (macOS, containers).
 */
export function performanceCores(): Promise<string | null> {
  found ??= (async () => {
    try {
      const mask =
        process.platform === 'win32'
          ? BigInt(await powershell(WINDOWS_CORES))
          : process.platform === 'linux'
            ? cpuListMask(await readFile('/sys/devices/cpu_core/cpus', 'utf8'))
            : 0n;
      return mask ? `0x${mask.toString(16)}` : null;
    } catch {
      return null;
    }
  })();
  return found;
}

/** Restrict a process, with all its threads, to the processors of the mask. */
export async function setAffinity(pid: number, mask: string): Promise<void> {
  if (process.platform === 'win32') {
    await powershell(`(Get-Process -Id ${pid}).ProcessorAffinity = ${BigInt(mask)}`);
  } else {
    await run('taskset', ['-a', '-p', mask, String(pid)]);
  }
}

/** The mask a process runs with, to check that it was applied (Windows). */
export async function affinityOf(pid: number): Promise<string> {
  const mask = await powershell(`[int64](Get-Process -Id ${pid}).ProcessorAffinity`);
  return `0x${BigInt(mask).toString(16)}`;
}
