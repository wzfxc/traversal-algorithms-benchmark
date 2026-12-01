import { uk } from '@pathfinding/shared';
import type { Metadata } from 'next';

import { ExperimentList } from '@/components/experiments/experiment-list';

export const metadata: Metadata = { title: `${uk.nav.experiments} — ${uk.app.title}` };

export default function Page() {
  return <ExperimentList />;
}
