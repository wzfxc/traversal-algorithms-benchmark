import { uk } from '@pathfinding/shared';
import Link from 'next/link';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function HomePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-10">
      <h1 className="text-3xl font-semibold">{uk.home.heading}</h1>
      <p className="text-muted-foreground">{uk.home.intro}</p>
      <Link href="/grid" className="block max-w-sm">
        <Card className="transition-colors hover:bg-accent">
          <CardHeader>
            <CardTitle>{uk.nav.grid}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">{uk.home.gridCard}</CardContent>
        </Card>
      </Link>
    </div>
  );
}
