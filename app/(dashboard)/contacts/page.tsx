'use client';

import dynamic from 'next/dynamic';

import { Suspense } from 'react';

const ContactsList = dynamic(
  () => import('@/components/contacts/ContactsList').then((mod) => mod.ContactsList),
  {
    ssr: false,
    loading: () => (
        <div className="h-full flex flex-col bg-background overflow-hidden rounded-xl shadow-sm border border-border">
          <div className="h-14 border-b border-border flex items-center justify-between px-4 bg-background">
            <div className="flex items-center gap-4">
              <h2 className="font-bold text-foreground uppercase tracking-tight text-lg">Contacts</h2>
            </div>
          </div>
          <div className="flex-1 flex items-center justify-center">
            <div className="animate-pulse text-muted-foreground">Loading...</div>
          </div>
        </div>
    ),
  },
);

export default function ContactsPage() {
  return (
    <Suspense fallback={null}>
      <ContactsList />
    </Suspense>
  );
}
