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
      <body className="min-h-screen bg-background text-foreground">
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
