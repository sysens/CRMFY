'use client';

import { SWRConfig } from 'swr';
import { TelegramCallPanel } from '@/components/telegram-call/TelegramCallPanel';
import { UtelSoftphoneProvider } from '@/components/utel/UtelSoftphoneProvider';

/** SWR: bir xil so'rov qisqa vaqt ichida takrorlanmasin, fokusda avtomatik yangilanish kamroq bo'lsin */
const swrDefaults = {
  dedupingInterval: 5000,
  revalidateOnFocus: false,
  revalidateIfStale: true,
};

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig value={swrDefaults}>
      <UtelSoftphoneProvider>
        {children}
      </UtelSoftphoneProvider>
      <TelegramCallPanel />
    </SWRConfig>
  );
}
