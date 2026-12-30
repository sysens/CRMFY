/**
 * Cross-tab storage synchronization
 */

export type StorageEventCallback = (key: string, newValue: string | null) => void

class StorageSync {
  private listeners: Map<string, Set<StorageEventCallback>> = new Map()
  private broadcastTimers: Map<string, NodeJS.Timeout> = new Map()

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', this.handleStorageChange)
    }
  }

  private handleStorageChange = (event: StorageEvent) => {
    if (!event.key) return

    const callbacks = this.listeners.get(event.key)
    if (callbacks) {
      callbacks.forEach(callback => {
        callback(event.key!, event.newValue)
      })
    }
  }

  subscribe(key: string, callback: StorageEventCallback) {
    if (!this.listeners.has(key)) {
      this.listeners.set(key, new Set())
    }
    this.listeners.get(key)!.add(callback)

    // Return unsubscribe function
    return () => {
      const callbacks = this.listeners.get(key)
      if (callbacks) {
        callbacks.delete(callback)
        if (callbacks.size === 0) {
          this.listeners.delete(key)
        }
      }
    }
  }

  broadcast(key: string, value: string | null, debounce = 100) {
    if (typeof window === 'undefined') return

    // ✅ Clear existing timer for debouncing
    const existingTimer = this.broadcastTimers.get(key)
    if (existingTimer) {
      clearTimeout(existingTimer)
    }

    // ✅ Set new debounced timer
    const timer = setTimeout(() => {
      if (value === null) {
        localStorage.removeItem(key)
      } else {
        localStorage.setItem(key, value)
      }

      // Trigger event manually for current tab
      window.dispatchEvent(
        new StorageEvent('storage', {
          key,
          newValue: value,
          oldValue: localStorage.getItem(key),
          storageArea: localStorage,
          url: window.location.href
        })
      )
      
      this.broadcastTimers.delete(key)
    }, debounce)

    this.broadcastTimers.set(key, timer)
  }

  cleanup() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this.handleStorageChange)
    }
    
    // Clear all timers
    this.broadcastTimers.forEach(timer => clearTimeout(timer))
    this.broadcastTimers.clear()
    this.listeners.clear()
  }
}

export const storageSync = new StorageSync()

// Login session sync
export const LOGIN_SESSION_KEY = 'auth:session:active'

export function broadcastLogin() {
  storageSync.broadcast(LOGIN_SESSION_KEY, Date.now().toString())
}

// Sessiya barcha tablar uchun umumiy: ish maydoni almashsa, boshqa tablar eski ma'lumot bilan
// yangi ish maydoniga yozib qo'ymasligi uchun qayta yuklanadi.
const WORKSPACE_SWITCH_KEY = 'auth:workspace:switched'

export function broadcastWorkspaceSwitch() {
  try {
    localStorage.setItem(WORKSPACE_SWITCH_KEY, Date.now().toString())
  } catch {
    // Xotira to'lgan bo'lsa ham joriy tab almashishi kerak
  }
}

export function subscribeToWorkspaceSwitch(callback: () => void) {
  return storageSync.subscribe(WORKSPACE_SWITCH_KEY, () => {
    callback()
  })
}

export function subscribeToLoginEvents(callback: () => void) {
  return storageSync.subscribe(LOGIN_SESSION_KEY, () => {
    callback()
  })
}
