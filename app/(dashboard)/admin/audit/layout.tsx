import type { ReactNode } from "react"

import { isDashboardWorkspaceAdmin, PermissionDeniedCard } from "../../_lib/dashboard-permissions"

export default async function AuditAccessLayout({ children }: { children: ReactNode }) {
  if (!(await isDashboardWorkspaceAdmin())) {
    return <PermissionDeniedCard title="Audit jurnali" />
  }

  return children
}
