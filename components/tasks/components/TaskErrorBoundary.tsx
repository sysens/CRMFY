/**
 * Task Error Boundary Component
 * 
 * Vazifalar sahifasidagi xatolarni ushlash uchun Error Boundary
 */

'use client'

import React, { Component, ErrorInfo, ReactNode } from 'react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { logger } from '@/lib/utils/logger'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
  errorInfo: ErrorInfo | null
}

export class TaskErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    }
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      error,
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState({
      error,
      errorInfo,
    })

    // Log error with context
    logger.error('TaskErrorBoundary caught an error', error, {
      componentStack: errorInfo.componentStack,
    })
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
    })
    
    // Reload the page (SSR safe)
    if (typeof window !== 'undefined') {
      window.location.reload()
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      return (
        <Card className="h-full flex flex-col items-center justify-center p-8 border-border bg-neutral-50 dark:bg-neutral-950">
          <div className="max-w-md text-center space-y-6">
            <div className="flex justify-center">
              <div className="rounded-full bg-red-100 dark:bg-red-900/20 p-4">
                <AlertTriangle className="w-12 h-12 text-red-600 dark:text-red-400" />
              </div>
            </div>
            
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-neutral-950 dark:text-neutral-50">
                Nimadir noto'g'ri ketdi
              </h2>
              <p className="text-neutral-500 dark:text-neutral-400">
                Vazifalar sahifasini yuklashda xatolik yuz berdi. 
                Iltimos sahifani yangilang yoki keyinroq qayta urinib ko'ring.
              </p>
            </div>

            {process.env.NODE_ENV === 'development' && this.state.error && (
              <details className="text-left bg-neutral-200 dark:bg-neutral-800 p-4 rounded-lg text-xs">
                <summary className="cursor-pointer font-semibold mb-2 text-neutral-950 dark:text-neutral-50">
                  Xatolik tafsilotlari (faqat development)
                </summary>
                <div className="space-y-2">
                  <div>
                    <strong className="text-red-600 dark:text-red-400">Xatolik:</strong>
                    <pre className="mt-1 overflow-auto text-neutral-500 dark:text-neutral-400">
                      {this.state.error.toString()}
                    </pre>
                  </div>
                  {this.state.errorInfo && (
                    <div>
                      <strong className="text-red-600 dark:text-red-400">Stack:</strong>
                      <pre className="mt-1 overflow-auto text-neutral-500 dark:text-neutral-400">
                        {this.state.errorInfo.componentStack}
                      </pre>
                    </div>
                  )}
                </div>
              </details>
            )}

            <div className="flex gap-3 justify-center">
              <Button
                onClick={this.handleReset}
                className="gap-2"
              >
                <RefreshCw size={16} />
                Sahifani yangilash
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    window.history.back()
                  }
                }}
              >
                Orqaga qaytish
              </Button>
            </div>
          </div>
        </Card>
      )
    }

    return this.props.children
  }
}
