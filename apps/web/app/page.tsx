import { uk } from '@pathfinding/shared';
import Link from 'next/link';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const CARDS = [
  { href: '/grid', title: uk.nav.grid, text: uk.home.gridCard },
  { href: '/region', title: uk.nav.region, text: uk.home.regionCard },
  { href: '/national', title: uk.nav.national, text: uk.home.nationalCard },
  { href: '/compare', title: uk.nav.compare, text: uk.home.compareCard },
  { href: '/experiments', title: uk.nav.experiments, text: uk.home.experimentsCard },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-10">
      <h1 className="text-3xl font-semibold">{uk.home.heading}</h1>
      <p className="text-muted-foreground">{uk.home.intro}</p>
      <div className="grid grid-cols-2 gap-4">
        {CARDS.map(({ href, title, text }) => (
          <Link key={href} href={href}>
            <Card className="h-full transition-colors hover:bg-accent">
              <CardHeader>
                <CardTitle>{title}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">{text}</CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
