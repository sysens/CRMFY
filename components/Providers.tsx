'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SWRConfig } from 'swr';
import { useState, useEffect } from 'react';
import '@/lib/client/offline-sync';
import { getAuthToken } from '@/lib/client/api';

/** SWR: bir xil so'rov qisqa vaqt ichida takrorlanmasin, fokusda avtomatik yangilanish kamroq bo'lsin */
const swrDefaults = {
  dedupingInterval: 5000,
  revalidateOnFocus: false,
  revalidateIfStale: true,
};

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
      },
    },
  }));

  useEffect(() => {
    getAuthToken().catch(() => {});
  }, []);

  return (
    <SWRConfig value={swrDefaults}>
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    </SWRConfig>
  );
}
