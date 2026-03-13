import { notFound } from "next/navigation"

import { isSentryTestSurfaceEnabled } from "@/lib/shared/sentry-test-surface"

import { TestSentryPageClient } from "./TestSentryPageClient"

export default function TestSentryPage() {
  if (!isSentryTestSurfaceEnabled()) {
    notFound()
  }

  return <TestSentryPageClient />
}
