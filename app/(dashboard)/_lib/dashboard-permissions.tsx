import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SESSION_COOKIE_NAME, getAuthBySessionId } from "@/lib/server/auth"
import { extractRequestContext } from "@/lib/server/auth/request-context"
import { hasResourceActionForAuth } from "@/lib/server/permissions"

export async function canOpenDashboardResource(resource: string, action = "view"): Promise<boolean> {
  const cookieStore = await cookies()
  const requestHeaders = await headers()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  if (!sessionId) {
    redirect("/login")
  }

  const auth = await getAuthBySessionId(
    sessionId,
    extractRequestContext({ headers: requestHeaders })
  )

  if (!auth) {
    redirect("/login")
  }

  if (!auth.workspace) {
    redirect("/onboarding/workspace")
  }

  return hasResourceActionForAuth(auth, resource, action)
}

export function PermissionDeniedCard({ title }: { title: string }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Card className="border-border/70 shadow-sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>Bu sahifaga kirish huquqingiz yo&apos;q.</CardDescription>
        </CardHeader>
      </Card>
    </div>
  )
}
