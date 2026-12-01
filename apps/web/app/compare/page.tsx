import { uk } from '@pathfinding/shared';
import type { Metadata } from 'next';

import { MapPage } from '@/components/map/map-page';

export const metadata: Metadata = { title: `${uk.nav.compare} — ${uk.app.title}` };

export default function Page() {
  return <MapPage mode="compare" />;
}
