import { uk } from '@pathfinding/shared';
import type { Metadata } from 'next';

import { GridPage } from '@/components/grid/grid-page';

export const metadata: Metadata = { title: `${uk.nav.grid} — ${uk.app.title}` };

export default function Page() {
  return <GridPage />;
}
