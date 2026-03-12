import { notFound } from "next/navigation";

import { SentryExamplePageClient } from "./SentryExamplePageClient";

export default function Page() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <SentryExamplePageClient />;
}
