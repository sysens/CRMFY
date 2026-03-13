import { notFound } from "next/navigation";

import { isSentryTestSurfaceEnabled } from "@/lib/shared/sentry-test-surface";

import { SentryExamplePageClient } from "./SentryExamplePageClient";

export default function Page() {
  if (!isSentryTestSurfaceEnabled()) {
    notFound();
  }

  return <SentryExamplePageClient />;
}
