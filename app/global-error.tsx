"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

import { AppErrorState } from "@/components/AppErrorState";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-50">
        <AppErrorState
          error={error}
          onRetry={reset}
          onReload={() => window.location.reload()}
          className="flex min-h-screen items-center justify-center p-6"
        />
      </body>
    </html>
  );
}
