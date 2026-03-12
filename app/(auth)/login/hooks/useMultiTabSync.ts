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
import { sanitizeReturnUrl } from '../utils/return-url'

interface UseMultiTabSyncProps {
  returnUrl: string
}

export function useMultiTabSync({ returnUrl }: UseMultiTabSyncProps): void {
  const router = useRouter()
  const safeReturnUrl = sanitizeReturnUrl(returnUrl)

  useEffect(() => {
    const unsubscribe = subscribeToLoginEvents(() => {
      // Another tab logged in, redirect this tab
      router.push(safeReturnUrl)
    })

    return () => {
      unsubscribe()
    }
  }, [router, safeReturnUrl])
}
