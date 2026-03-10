/**
 * Logger Utility
 * 
 * Production-safe logging with Sentry integration
 */

import type { SeverityLevel } from '@sentry/nextjs'

type LogLevel = 'info' | 'warn' | 'error' | 'debug'

interface LogContext {
  [key: string]: unknown
}

function getConsoleInstance(): Console | null {
  const consoleValue = Reflect.get(globalThis, 'console')
  return typeof consoleValue === 'object' && consoleValue !== null
    ? (consoleValue as Console)
    : null
}

class Logger {
  private isDevelopment = process.env.NODE_ENV === 'development'
  private isBrowser = typeof window !== 'undefined'

  /**
   * Log info message
   */
  info(message: string, context?: LogContext): void {
    if (this.isDevelopment) {
      getConsoleInstance()?.info(`[INFO] ${message}`, context || '')
    }
  }

  /**
   * Log warning message
   */
  warn(message: string, context?: LogContext): void {
    if (this.isDevelopment) {
      console.warn(`[WARN] ${message}`, context || '')
    }
    
    // Send to Sentry in production
    if (!this.isDevelopment && this.isBrowser) {
      this.sendToSentry('warn', message, context)
    }
  }

  /**
   * Log error message
   */
  error(message: string, error?: Error | unknown, context?: LogContext): void {
    if (this.isDevelopment) {
      console.error(`[ERROR] ${message}`, error, context || '')
    }
    
    // Always send errors to Sentry
    if (this.isBrowser) {
      this.sendToSentry('error', message, { ...context, error })
    }
  }

  /**
   * Log debug message (only in development)
   */
  debug(message: string, context?: LogContext): void {
    if (this.isDevelopment) {
      getConsoleInstance()?.debug(`[DEBUG] ${message}`, context || '')
    }
  }

  /**
   * Send to Sentry
   */
  private sendToSentry(level: LogLevel, message: string, context?: LogContext): void {
    if (!this.isBrowser) return

    try {
      const Sentry = (window as typeof window & { Sentry?: typeof import('@sentry/nextjs') }).Sentry
      
      if (Sentry) {
        // Map LogLevel to SeverityLevel
        const sentryLevel: SeverityLevel = level === 'warn' ? 'warning' : level as SeverityLevel
        
        if (level === 'error' && context?.error instanceof Error) {
          Sentry.captureException(context.error, {
            level: sentryLevel,
            extra: { message, ...context },
          })
        } else {
          Sentry.captureMessage(message, {
            level: sentryLevel,
            extra: context,
          })
        }
      }
    } catch (err) {
      // Silently fail - don't break app if Sentry fails
      if (this.isDevelopment) {
        getConsoleInstance()?.error('Failed to send to Sentry:', err)
      }
    }
  }
}

export const logger = new Logger()
