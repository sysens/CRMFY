'use client'

import { useEffect } from 'react'
import useSWR from 'swr'

import ShapeGrid from '@/components/react-bits/ShapeGrid'
import { api } from '@/lib/client/api'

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
      void mutate()
    }

    window.addEventListener('crm:profile-updated', handleProfileUpdated)
    return () => window.removeEventListener('crm:profile-updated', handleProfileUpdated)
  }, [mutate])

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-background">
      {backgroundImageUrl ? (
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: `url(${JSON.stringify(backgroundImageUrl)})` }}
        />
      ) : (
        <ShapeGrid
          borderColor="rgba(38 38 38)"
          className="opacity-70 dark:opacity-35"
          direction="diagonal"
          fadeColor="rgba(0, 0, 0, 0)"
          hoverFillColor="rgba(43, 127, 255, 0.18)"
          hoverTrailAmount={5}
          shape="square"
          speed={0.35}
          squareSize={44}
        />
      )}
      <div className={backgroundImageUrl ? 'absolute inset-0 bg-background/45 dark:bg-background/55' : 'absolute inset-0 bg-background/72 dark:bg-background/50'} />
    </div>
  )
}
