'use client';

import { SWRConfig } from 'swr';

/** SWR: bir xil so'rov qisqa vaqt ichida takrorlanmasin, fokusda avtomatik yangilanish kamroq bo'lsin */
const swrDefaults = {
  dedupingInterval: 5000,
  revalidateOnFocus: false,
  revalidateIfStale: true,
};

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig value={swrDefaults}>
      {children}
    </SWRConfig>
  );
}
