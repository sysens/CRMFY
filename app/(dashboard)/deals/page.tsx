'use client';

import dynamic from 'next/dynamic';
import { BoardLoadingSkeleton } from '@/components/deals/components/BoardLoadingSkeleton'

const DealsBoard = dynamic(
  () => import('@/components/deals/DealsBoard').then((mod) => mod.DealsBoard),
  {
    ssr: false,
    loading: () => <BoardLoadingSkeleton title="Bitimlar" />,
  },
);

export default function DealsPage() {
  return <DealsBoard />;
}
