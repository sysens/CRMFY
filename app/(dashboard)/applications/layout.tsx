import type { ReactNode } from "react"

import { isDashboardModuleEnabled, ModuleDisabledCard } from "../_lib/dashboard-permissions"

export default async function ApplicationsModuleLayout({ children }: { children: ReactNode }) {
  if (!(await isDashboardModuleEnabled("education"))) {
    return <ModuleDisabledCard module="education" />
  }

  return children
}
