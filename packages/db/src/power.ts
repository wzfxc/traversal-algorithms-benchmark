import type { Environment } from '@pathfinding/shared';

/**
 * Whether the power was not the same all the time: between the start and the end of a session,
 * or between the sessions of a continued experiment. Looking only at both ends misses a change
 * that was undone in between.
 */
export function powerDiffers(sessions: readonly Environment[]): boolean {
  const states = sessions.flatMap((s) => (s.powerAtEnd ? [s.power, s.powerAtEnd] : [s.power]));
  return states.some((p) => p.source !== states[0]!.source || p.plan !== states[0]!.plan);
}
