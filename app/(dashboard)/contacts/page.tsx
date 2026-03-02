'use client';

import dynamic from 'next/dynamic';

import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton'

function ContactsPageSkeleton() {
  return (
    <div className="h-full flex flex-col bg-background overflow-hidden rounded-xl shadow-sm border border-border">
      <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-background">
        <Skeleton className="h-6 w-36" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-8 w-36" />
        </div>
      </div>
      <div className="p-4 border-b border-border flex flex-wrap gap-3 items-center bg-muted/50">
        <Skeleton className="h-10 w-full max-w-md" />
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-10 w-40" />
      </div>
      <div className="p-4 space-y-3">
        {Array.from({ length: 7 }).map((_, index) => (
          <Skeleton key={index} className="h-12 w-full" />
        ))}
      </div>
    </div>
  )
}

const ContactsList = dynamic(
  () => import('@/components/contacts/ContactsList').then((mod) => mod.ContactsList),
  {
    ssr: false,
    loading: () => <ContactsPageSkeleton />,
  },
);

export default function ContactsPage() {
  return (
    <Suspense fallback={<ContactsPageSkeleton />}>
      <ContactsList />
    </Suspense>
  );
}
