'use client'

import { useEffect } from 'react'
import useSWR from 'swr'

import ShapeGrid from '@/components/react-bits/ShapeGrid'
import { api } from '@/lib/client/api'
import { resolveCssUrl } from '@/lib/client/css-url'
import { cn } from '@/lib/utils'

interface MeBackgroundResponse {
  user?: {
    dashboardConfig?: {
      backgroundImageUrl?: string | null
    } | null
  }
}

export function AuthenticatedShapeGridBackground() {
  const { data, mutate } = useSWR<MeBackgroundResponse>(
    '/api/me',
    (url: string) => api.request<MeBackgroundResponse>(url),
    { revalidateOnFocus: false }
  )
  const backgroundImageUrl = data?.user?.dashboardConfig?.backgroundImageUrl?.trim() ?? ''

  useEffect(() => {
    const handleProfileUpdated = () => {
      // Serverdan qayta olish — PATCH bilan yangilangan data ni ko'rish uchun
      void mutate(undefined, { revalidate: true })
    }

    window.addEventListener('crm:profile-updated', handleProfileUpdated)
    return () => window.removeEventListener('crm:profile-updated', handleProfileUpdated)
  }, [mutate])

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none fixed inset-0 z-0 overflow-hidden",
        backgroundImageUrl ? "bg-transparent" : "bg-neutral-50 dark:bg-neutral-950"
      )}
    >
      {backgroundImageUrl ? (
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: resolveCssUrl(backgroundImageUrl) }}
        />
      ) : (
        <ShapeGrid
          borderColor="rgba(38 38 38)"
          className="opacity-70 dark:opacity-35"
          direction="diagonal"
          fadeColor="rgba(0, 0, 0, 0)"
          hoverFillColor="var(--primary)"
          hoverTrailAmount={5}
          shape="square"
          speed={0.35}
          squareSize={44}
        />
      )}
      <div className={backgroundImageUrl ? 'absolute inset-0 bg-neutral-50/45 dark:bg-neutral-950/55' : 'absolute inset-0 bg-neutral-50/72 dark:bg-neutral-950/50'} />
    </div>
  )
}
