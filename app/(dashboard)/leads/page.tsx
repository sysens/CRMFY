import { LeadsBoard } from '@/components/leads/LeadsBoard'
import { canOpenDashboardResource, PermissionDeniedCard } from '../_lib/dashboard-permissions'

export default async function LeadsPage() {
  if (!(await canOpenDashboardResource('leads'))) {
    return <PermissionDeniedCard title="Lidlar" />
  }

  return <LeadsBoard />
}
