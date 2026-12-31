import type { ReactNode } from "react"

import { isDashboardWorkspaceAdmin, PermissionDeniedCard } from "../../_lib/dashboard-permissions"

export default async function TrashAccessLayout({ children }: { children: ReactNode }) {
  if (!(await isDashboardWorkspaceAdmin())) {
    return <PermissionDeniedCard title="Savatcha" />
  }

  return children
}
