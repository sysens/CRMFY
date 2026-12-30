'use client'

import { useEffect, useRef } from 'react'

import { clearSessionNotification, showSessionNotification } from '@/lib/client/session-notifications'

interface FailedIntegration {
  id: string
  name: string
  provider: string
  status: string
}

export function IntegrationStatusAlerts() {
  const activeFailureIdsRef = useRef<Set<string>>(new Set())

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/integrations/all-status')
      if (!res.ok) return;
      
      const data = (await res.json()) as { failed?: FailedIntegration[] }
      const failed = Array.isArray(data.failed) ? data.failed : []
      const currentFailureIds = new Set<string>()
      
      failed.forEach((int: FailedIntegration) => {
        currentFailureIds.add(int.id)
        showSessionNotification({
          key: `integration-failed:${int.id}`,
          type: "error",
          title: `${int.provider} integratsiyasi uzildi`,
          description: `${int.name} akkaunti uzilgan. Integratsiyalar bo'limidan qayta ulang.`,
          duration: 10000,
          action: {
            label: "Sozlamalar",
            onClick: () => {
              window.location.href = "/settings?tab=integrations"
            },
          },
        })
      })
      
      activeFailureIdsRef.current.forEach((id) => {
        if (!currentFailureIds.has(id)) {
          clearSessionNotification(`integration-failed:${id}`)
        }
      })
      activeFailureIdsRef.current = currentFailureIds
    } catch (error) {
      console.error('Failed to fetch integration status:', error)
    }
  }

  useEffect(() => {
    void fetchStatus()
    const interval = setInterval(() => {
      void fetchStatus()
    }, 5 * 60 * 1000)
    return () => clearInterval(interval);
  }, [])

  return null
}
