'use client';

import { uk } from '@pathfinding/shared';
import { useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import {
  applyChoice,
  isDark,
  nextChoice,
  readChoice,
  subscribeTheme,
  systemDark,
  type ThemeChoice,
} from '@/lib/theme';

const ICONS: Record<ThemeChoice, string> = { system: '◐', light: '☀', dark: '☾' };

/** The theme in force: for components that cannot follow CSS variables (charts). */
export function useDark(): boolean {
  return useSyncExternalStore(
    subscribeTheme,
    () => isDark(readChoice(), systemDark()),
    () => false,
  );
}

/** System → light → dark. */
export function ThemeToggle() {
  const choice = useSyncExternalStore<ThemeChoice>(subscribeTheme, readChoice, () => 'system');
  return (
    <Button
      variant="ghost"
      size="sm"
      className="ml-auto"
      onClick={() => applyChoice(nextChoice(choice))}
      title={uk.theme.title}
      aria-label={`${uk.theme.title}: ${uk.theme[choice]}`}
    >
      <span aria-hidden>{ICONS[choice]}</span> {uk.theme[choice]}
    </Button>
  );
}
