/**
 * Multi-Tab Sync Hook
 * 
 * Ko'p tab'lar orasida login holatini sinxronlash uchun custom hook
 * 
 * Note: storage event faqat boshqa tab'larda trigger bo'ladi, current tab'da emas.
 * Bu browser'ning expected behavior'i - localStorage o'zgarishi faqat boshqa
 * window/tab'larga broadcast qilinadi.
 */

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { subscribeToLoginEvents } from '@/lib/client/storage-sync'

interface UseMultiTabSyncProps {
  returnUrl: string
}

export function useMultiTabSync({ returnUrl }: UseMultiTabSyncProps): void {
  const router = useRouter()

  useEffect(() => {
    const unsubscribe = subscribeToLoginEvents(() => {
      // Another tab logged in, redirect this tab
      router.push(returnUrl)
    })

    return () => {
      unsubscribe()
    }
  }, [router, returnUrl])
}
