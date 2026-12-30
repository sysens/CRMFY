import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"

import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SESSION_COOKIE_NAME, getAuthBySessionId } from "@/lib/server/auth"
import { extractRequestContext } from "@/lib/server/auth/request-context"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { isWorkspaceModuleEnabled } from "@/lib/server/workspace-settings"
import { WORKSPACE_MODULES, type WorkspaceModuleKey } from "@/lib/shared/workspace-modules"

/** Login'dan keyin foydalanuvchi ochmoqchi bo'lgan sahifaga qaytadi (manzilni proxy.ts yozadi) */
export function redirectToLogin(requestHeaders: Pick<Headers, "get">): never {
  const returnUrl = requestHeaders.get("x-return-url")
  redirect(returnUrl ? `/login?returnUrl=${encodeURIComponent(returnUrl)}` : "/login")
}

async function resolveDashboardAuth() {
  const cookieStore = await cookies()
  const requestHeaders = await headers()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  if (!sessionId) {
    redirectToLogin(requestHeaders)
  }

  const auth = await getAuthBySessionId(
    sessionId,
    extractRequestContext({ headers: requestHeaders })
  )

  if (!auth) {
    redirectToLogin(requestHeaders)
  }

  if (!auth.workspace) {
    redirect("/onboarding/workspace")
  }

  return { ...auth, workspace: auth.workspace }
}

export async function canOpenDashboardResource(resource: string, action = "view"): Promise<boolean> {
  const auth = await resolveDashboardAuth()
  return hasResourceActionForAuth(auth, resource, action)
}

export async function isDashboardAdmin(): Promise<boolean> {
  const auth = await resolveDashboardAuth()
  return auth.user.isAdmin || auth.membership?.role === "admin"
}

export async function isDashboardModuleEnabled(module: WorkspaceModuleKey): Promise<boolean> {
  const auth = await resolveDashboardAuth()
  return isWorkspaceModuleEnabled(auth.workspace.id, module)
}

export function ModuleDisabledCard({ module }: { module: WorkspaceModuleKey }) {
  const definition = WORKSPACE_MODULES[module]
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Card className="border-border/70 shadow-sm">
        <CardHeader>
          <CardTitle>{definition.label}</CardTitle>
          <CardDescription>
            Bu bo&apos;lim &quot;{definition.label}&quot; moduliga tegishli va workspace uchun yoqilmagan.
            Administrator uni Sozlamalar → Modullar bo&apos;limidan yoqishi mumkin.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  )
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
