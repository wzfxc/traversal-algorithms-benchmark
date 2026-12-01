import { uk } from '@pathfinding/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { ExperimentDashboard } from '@/components/experiments/experiment-dashboard';

export const metadata: Metadata = { title: `${uk.nav.experiments} — ${uk.app.title}` };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <ExperimentDashboard id={id} />;
}
