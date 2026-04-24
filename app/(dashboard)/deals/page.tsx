import { DealsBoard } from '@/components/deals/DealsBoard'
import { canOpenDashboardResource, PermissionDeniedCard } from '../_lib/dashboard-permissions'

export default async function DealsPage() {
  if (!(await canOpenDashboardResource('deals'))) {
    return <PermissionDeniedCard title="Bitimlar" />
  }

  return <DealsBoard />
}
