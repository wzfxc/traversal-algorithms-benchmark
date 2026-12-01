'use client';

import { uk } from '@pathfinding/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { ThemeToggle } from './theme-toggle';

const PAGES = [
  { href: '/', label: uk.nav.home, ready: true },
  { href: '/grid', label: uk.nav.grid, ready: true },
  { href: '/region', label: uk.nav.region, ready: true },
  { href: '/national', label: uk.nav.national, ready: true },
  { href: '/compare', label: uk.nav.compare, ready: true },
  { href: '/experiments', label: uk.nav.experiments, ready: true },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <header className="border-b">
      <nav className="mx-auto flex max-w-[1700px] items-center gap-1 px-6 py-2 text-sm">
        <span className="mr-4 font-semibold">{uk.app.title}</span>
        {PAGES.map(({ href, label, ready }) =>
          ready ? (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? 'page' : undefined}
              className="rounded-md px-3 py-1.5 hover:bg-accent aria-[current=page]:bg-secondary aria-[current=page]:font-medium"
            >
              {label}
            </Link>
          ) : (
            <span key={href} className="px-3 py-1.5 text-muted-foreground/70">
              {label} <span className="text-xs">({uk.nav.soon})</span>
            </span>
          ),
        )}
        <ThemeToggle />
      </nav>
    </header>
  );
}
