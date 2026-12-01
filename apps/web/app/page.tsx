import {
  ALGORITHM_COLORS,
  ALGORITHM_GRAPHS,
  ALGORITHM_NAMES,
  algorithmIdSchema,
  uk,
} from '@pathfinding/shared';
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
    <div className="mx-auto max-w-5xl space-y-6 py-10">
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

      <section className="space-y-3" aria-labelledby="algorithms">
        <h2 id="algorithms" className="text-xl font-semibold">
          {uk.home.algorithmsHeading}
        </h2>
        <p className="text-sm text-muted-foreground">{uk.home.algorithmsIntro}</p>
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-sm" data-testid="algorithms">
            <colgroup>
              <col className="w-44" />
              <col className="w-[34%]" />
              <col className="w-32" />
              <col />
              <col className="w-28" />
            </colgroup>
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                {Object.values(uk.home.columns).map((label) => (
                  <th key={label} className="py-1 pr-3 font-normal">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {algorithmIdSchema.options.map((id) => (
                <tr key={id} className="border-b align-top last:border-0">
                  <td className="py-2 pr-3 font-medium">
                    <span
                      className="mr-2 inline-block size-3 rounded-full align-middle"
                      style={{ background: ALGORITHM_COLORS[id] }}
                    />
                    {ALGORITHM_NAMES[id]}
                  </td>
                  <td className="py-2 pr-3">{uk.algorithms[id].description}</td>
                  <td className="py-2 pr-3 tabular-nums">{uk.algorithms[id].complexity}</td>
                  <td className="py-2 pr-3">{uk.algorithms[id].guarantee}</td>
                  <td className="py-2">
                    {ALGORITHM_GRAPHS[id].map((on) => uk.home.where[on]).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-1">
        <h2 className="text-xl font-semibold">{uk.home.dataHeading}</h2>
        <p className="text-sm text-muted-foreground">{uk.home.data}</p>
      </section>
    </div>
  );
}
