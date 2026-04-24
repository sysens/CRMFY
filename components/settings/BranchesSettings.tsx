'use client'

import OrgStructureSettings from "./OrgStructureSettings"

interface BranchesSettingsProps {
  defaultView?: "branches" | "departments"
}

export default function BranchesSettings({ defaultView = "branches" }: BranchesSettingsProps) {
  return <OrgStructureSettings defaultView={defaultView} />
}
