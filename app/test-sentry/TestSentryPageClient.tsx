"use client"

import * as Sentry from "@sentry/nextjs"
import { Bug, ShieldAlert } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export function TestSentryPageClient() {
  const handleClick = async () => {
    const eventId = Sentry.captureException(new Error("Manual test error from button"))
    if (!eventId) {
      toast.error("Xatoni Sentry'ga yuborib bo'lmadi")
      return
    }

    const flushed = await Sentry.flush(2000)
    if (flushed) {
      toast.success("Xato Sentry'ga yuborildi")
      return
    }

    toast.error("Xatoni Sentry'ga yuborib bo'lmadi")
  }

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-neutral-50 dark:bg-neutral-950 px-4 py-10">
      <Card className="w-full max-w-lg rounded-3xl border-border/70 shadow-sm">
        <CardHeader className="space-y-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-500/10 text-orange-500">
            <ShieldAlert size={22} />
          </div>
          <div className="space-y-2">
            <CardTitle>Sentry test sahifasi</CardTitle>
            <CardDescription>
              Monitoring konfiguratsiyasini tez tekshirish uchun qo&apos;lda demo xato yuboradi.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <Button onClick={handleClick} className="w-full gap-2 rounded-2xl">
            <Bug size={16} />
            Test xatoni yuborish
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
