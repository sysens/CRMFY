'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { AlertTriangle } from 'lucide-react'
import * as Sentry from '@sentry/nextjs'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // Log error to Sentry
    Sentry.captureException(error, {
      tags: { component: 'LoginPage', type: 'error-boundary' },
      extra: { digest: error.digest }
    })
  }, [error])

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">
            <div className="rounded-full bg-destructive/10 p-3">
              <AlertTriangle className="h-6 w-6 text-destructive" />
            </div>
          </div>
          <CardTitle className="text-2xl">Xatolik yuz berdi</CardTitle>
          <CardDescription>
            Login sahifasini yuklashda muammo yuz berdi
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="bg-neutral-200 dark:bg-neutral-800 p-4 rounded-lg">
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              Agar muammo davom etsa, administrator bilan bog'laning.
            </p>
            {error.digest && (
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-2">
                Xato kodi: {error.digest}
              </p>
            )}
          </div>
        </CardContent>
        <CardFooter className="flex gap-2">
          <Button
            onClick={reset}
            className="flex-1"
          >
            Qaytadan urinish
          </Button>
          <Button
            onClick={() => window.location.href = '/'}
            variant="outline"
            className="flex-1"
          >
            Bosh sahifa
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
