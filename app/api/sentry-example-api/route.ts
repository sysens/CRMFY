import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

import { isSentryTestSurfaceEnabled } from "@/lib/shared/sentry-test-surface";

export const dynamic = "force-dynamic";

class SentryExampleAPIError extends Error {
  constructor(message: string | undefined) {
    super(message);
    this.name = "SentryExampleAPIError";
  }
}

// A faulty API route to test Sentry's error monitoring
export function GET() {
  if (!isSentryTestSurfaceEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  Sentry.logger.info("Sentry example API called");
  throw new SentryExampleAPIError(
    "This error is raised on the backend called by the example page.",
  );
}
