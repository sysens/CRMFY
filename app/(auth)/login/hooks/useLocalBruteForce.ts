/**
 * Local Brute Force Protection Hook
 * 
 * Mahalliy brute force hujumlaridan himoya uchun custom hook
 */

import { useEffect, useMemo, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useLocalStorage } from '@/lib/client/hooks'
import { 
  MAX_LOCAL_ATTEMPTS, 
  LOCAL_ATTEMPT_WINDOW_MS,
  STORAGE_KEY_LOGIN_ATTEMPTS 
} from '../constants'

interface UseLocalBruteForceReturn {
  localAttempts: number[]
  addAttempt: () => void
  clearAttempts: () => void
  localBlocked: boolean
  remainingTime: number
}

export function useLocalBruteForce(): UseLocalBruteForceReturn {
  const [localAttempts, setLocalAttempts] = useLocalStorage<number[]>(STORAGE_KEY_LOGIN_ATTEMPTS, [])
  const [currentTime, setCurrentTime] = useState(() => Date.now())

  const activeAttempts = useMemo(
    () => localAttempts.filter((attemptTime) => currentTime - attemptTime < LOCAL_ATTEMPT_WINDOW_MS),
    [currentTime, localAttempts]
  )

  const localBlocked = useMemo(() => activeAttempts.length >= MAX_LOCAL_ATTEMPTS, [activeAttempts.length])

  const remainingTime = useMemo(() => {
    if (!localBlocked || activeAttempts.length === 0) {
      return 0
    }

    const oldestAttempt = activeAttempts[0]
    return Math.max(0, Math.ceil((LOCAL_ATTEMPT_WINDOW_MS - (currentTime - oldestAttempt)) / 1000))
  }, [activeAttempts, currentTime, localBlocked])

  // Countdown timer for remaining time
  useEffect(() => {
    if (!localBlocked || remainingTime <= 0) {
      return
    }

    const timer = setInterval(() => {
      setCurrentTime(Date.now())
    }, 1000)

    return () => clearInterval(timer)
  }, [localBlocked, remainingTime])

  const addAttempt = () => {
    try {
      const now = Date.now()
      setCurrentTime(now)
      setLocalAttempts((previousAttempts) => [
        ...previousAttempts.filter((attemptTime) => now - attemptTime < LOCAL_ATTEMPT_WINDOW_MS),
        now,
      ])
    } catch (error) {
      // Silently fail if localStorage quota exceeded
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to add login attempt:', error)
      }
      Sentry.captureException(error, {
        tags: { component: 'useLocalBruteForce', action: 'add-attempt' },
        level: 'warning'
      })
    }
  }

  const clearAttempts = () => {
    try {
      setCurrentTime(Date.now())
      setLocalAttempts([])
    } catch (error) {
      // Silently fail if localStorage quota exceeded
      if (process.env.NODE_ENV === 'development') {
        console.error('Failed to clear login attempts:', error)
      }
      Sentry.captureException(error, {
        tags: { component: 'useLocalBruteForce', action: 'clear-attempts' },
        level: 'warning'
      })
    }
  }

  return {
    localAttempts,
    addAttempt,
    clearAttempts,
    localBlocked,
    remainingTime,
  }
}
