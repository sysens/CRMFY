/**
 * Local Brute Force Protection Hook
 * 
 * Mahalliy brute force hujumlaridan himoya uchun custom hook
 */

import { useState, useEffect } from 'react'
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
  const [localBlocked, setLocalBlocked] = useState(false)
  const [remainingTime, setRemainingTime] = useState(0)

  useEffect(() => {
    try {
      if (localAttempts.length >= MAX_LOCAL_ATTEMPTS) {
        const oldestAttempt = localAttempts[0]
        const timeSinceOldest = Date.now() - oldestAttempt
        
        if (timeSinceOldest < LOCAL_ATTEMPT_WINDOW_MS) {
          setLocalBlocked(true)
          const remaining = Math.ceil((LOCAL_ATTEMPT_WINDOW_MS - timeSinceOldest) / 1000)
          setRemainingTime(remaining)
        } else {
          // Clear old attempts
          setLocalAttempts(prev => prev.filter(t => Date.now() - t < LOCAL_ATTEMPT_WINDOW_MS))
          setLocalBlocked(false)
          setRemainingTime(0)
        }
      } else {
        setLocalBlocked(false)
        setRemainingTime(0)
      }
    } catch (error) {
      // Fallback if localStorage fails (quota exceeded, etc.)
      if (process.env.NODE_ENV === 'development') {
        console.error('LocalStorage error:', error)
      }
      Sentry.captureException(error, {
        tags: { component: 'useLocalBruteForce', action: 'check-attempts' },
        level: 'warning'
      })
      setLocalBlocked(false)
      setRemainingTime(0)
    }
  }, [localAttempts, setLocalAttempts])

  // Countdown timer for remaining time
  useEffect(() => {
    if (!localBlocked || remainingTime <= 0) return
    
    const timer = setInterval(() => {
      setRemainingTime(prev => {
        const newTime = Math.max(0, prev - 1)
        if (newTime === 0) {
          setLocalBlocked(false)
        }
        return newTime
      })
    }, 1000)
    
    return () => clearInterval(timer)
  }, [localBlocked, remainingTime])

  const addAttempt = () => {
    try {
      setLocalAttempts(prev => [...prev, Date.now()])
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
