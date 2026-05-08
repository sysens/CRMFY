"use client"

import { AlertCircle } from "lucide-react"

import { getErrorPresentation, type ErrorLike } from "@/lib/shared/error-presentation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"

interface AppErrorStateProps {
  error?: ErrorLike | null
  onRetry?: () => void
  onReload?: () => void
  className?: string
}

export function AppErrorState({
  error,
  onRetry,
  onReload,
  className,
}: AppErrorStateProps) {
  const presentation = getErrorPresentation(error)
  const showDebugDetails =
    process.env.NODE_ENV !== "production" && Boolean(presentation.debugMessage)

  return (
    <div className={className ?? "flex min-h-[40vh] items-center justify-center p-6"}>
      <Card className="w-full max-w-xl border-border/80 shadow-sm">
        <CardHeader className="items-center gap-3 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full border border-destructive/30 bg-destructive/10">
            <AlertCircle className="h-6 w-6 text-destructive" />
          </div>
          <CardTitle className="text-xl">{presentation.title}</CardTitle>
          <p className="max-w-lg text-sm text-neutral-500 dark:text-neutral-400">{presentation.message}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {showDebugDetails ? (
            <details className="rounded-md border border-border bg-neutral-200/30 dark:bg-neutral-800/30 px-3 py-2 text-left">
              <summary className="cursor-pointer text-sm font-medium text-neutral-950 dark:text-neutral-50">
                Texnik tafsilotlar
              </summary>
              <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-neutral-500 dark:text-neutral-400">
                {presentation.debugMessage}
              </pre>
            </details>
          ) : null}
        </CardContent>
        {onRetry || onReload ? (
          <CardFooter className="justify-center gap-2">
            {onRetry ? (
              <Button onClick={onRetry} variant="outline" size="sm">
                Qayta urinish
              </Button>
            ) : null}
            {onReload ? (
              <Button onClick={onReload} variant="default" size="sm">
                Sahifani yangilash
              </Button>
            ) : null}
          </CardFooter>
        ) : null}
      </Card>
    </div>
  )
}
