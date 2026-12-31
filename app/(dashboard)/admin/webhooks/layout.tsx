import type { ReactNode } from "react"

import { canManageDashboardWorkspace, PermissionDeniedCard } from "../../_lib/dashboard-permissions"

export default async function WebhooksAccessLayout({ children }: { children: ReactNode }) {
  if (!(await canManageDashboardWorkspace())) {
    return <PermissionDeniedCard title="Webhook jurnali" />
  }

  return children
}
