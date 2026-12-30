'use client'

import OrgStructureSettings from "./OrgStructureSettings"

interface BranchesSettingsProps {
  defaultView?: "branches" | "departments"
  canEdit?: boolean
}

export default function BranchesSettings({ defaultView = "branches", canEdit = true }: BranchesSettingsProps) {
  return <OrgStructureSettings defaultView={defaultView} canEdit={canEdit} />
}
