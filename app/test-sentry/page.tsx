import { notFound } from "next/navigation"

import { TestSentryPageClient } from "./TestSentryPageClient"

export default function TestSentryPage() {
  if (process.env.NODE_ENV === "production") {
    notFound()
  }

  return <TestSentryPageClient />
}
