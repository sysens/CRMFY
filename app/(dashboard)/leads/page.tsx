'use client';

import dynamic from 'next/dynamic';
import { BoardLoadingSkeleton } from '@/components/deals/components/BoardLoadingSkeleton'

const LeadsBoard = dynamic(
  () => import('@/components/leads/LeadsBoard').then((mod) => mod.LeadsBoard),
  {
    ssr: false,
    loading: () => <BoardLoadingSkeleton title="Lidlar" />,
  },
);

export default function LeadsPage() {
  return <LeadsBoard />;
}
