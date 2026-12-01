/** What an experiment ran on, and the controls a measurement needs from Node. */
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { arch, cpus, release, totalmem, type, version } from 'node:os';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { promisify } from 'node:util';

import type { Environment } from '@pathfinding/shared';

import { powershell } from './affinity';

const run = promisify(execFile);

/** Output of a command, or `null` if it cannot be run. */
async function output(command: string, args: string[], cwd?: string): Promise<string | null> {
  try {
    return (await run(command, args, { cwd, timeout: 15_000, windowsHide: true })).stdout.trim();
  } catch {
    return null;
  }
}

/** The overlays of Windows ("power mode" in the settings). */
const POWER_MODES: Readonly<Record<string, string>> = {
  'ded574b5-45a0-4f42-8737-46345c09c238': 'best-performance',
  '3af9b8d9-7c97-431d-ad78-34a8bfea439f': 'better-performance',
  '00000000-0000-0000-0000-000000000000': 'balanced',
  '961cc777-2547-4f9d-8174-7d86181b8a7a': 'best-efficiency',
};

export async function powerState(): Promise<Environment['power']> {
  if (process.platform === 'win32') {
    const [state, plan] = await Promise.all([
      // The power line, then the overlay in force for it.
      powershell(
        'Add-Type -AssemblyName System.Windows.Forms; ' +
          '$line = [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus; ' +
          "$schemes = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\User\\PowerSchemes'; " +
          '$line; if ($line -eq "Offline") { $schemes.ActiveOverlayDcPowerScheme } ' +
          'else { $schemes.ActiveOverlayAcPowerScheme }',
      ).catch(() => ''),
      // `chcp` makes powercfg print localized plan names in UTF-8.
      output('cmd.exe', ['/d', '/s', '/c', 'chcp 65001 >nul && powercfg /getactivescheme']),
    ]);
    const [line, overlay] = state.split(/\r?\n/);
    return {
      source: line === 'Online' ? 'ac' : line === 'Offline' ? 'battery' : 'unknown',
      plan: plan?.replace(/^[^:]*:\s*/, '') || null,
      mode: overlay ? (POWER_MODES[overlay.toLowerCase()] ?? overlay) : null,
    };
  }
  if (process.platform === 'linux') {
    const root = '/sys/class/power_supply';
    try {
      for (const supply of await readdir(root)) {
        if ((await readFile(`${root}/${supply}/type`, 'utf8')).trim() !== 'Mains') continue;
        const online = (await readFile(`${root}/${supply}/online`, 'utf8')).trim() === '1';
        return { source: online ? 'ac' : 'battery', plan: null };
      }
    } catch {
      // A container or a server without power information.
    }
  }
  return { source: 'unknown', plan: null };
}

export async function collectEnvironment(
  repository: string,
  workers: number,
): Promise<Environment> {
  const [gitCommit, status, power] = await Promise.all([
    output('git', ['rev-parse', 'HEAD'], repository),
    output('git', ['status', '--porcelain'], repository),
    powerState(),
  ]);
  const processors = cpus();
  return {
    startedAt: new Date().toISOString(),
    cpu: processors[0]?.model.trim() ?? 'unknown',
    cores: processors.length,
    ramBytes: totalmem(),
    os: `${type()} ${release()} ${arch()} (${version()})`,
    node: process.version,
    v8: process.versions.v8,
    gitCommit,
    gitDirty: status === null ? null : status !== '',
    power,
    workers,
  };
}

/**
 * The garbage collector of this thread. The CLI is started with `--expose-gc`; elsewhere, as in
 * the API, the flag is switched on here.
 */
export function garbageCollector(): () => void {
  if (globalThis.gc) return () => void globalThis.gc!();
  setFlagsFromString('--expose-gc');
  return runInNewContext('gc') as () => void;
}
