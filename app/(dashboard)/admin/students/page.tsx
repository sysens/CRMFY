import { AdminStudentsPage } from '@/components/admin/AdminStudentsPage'
import { isDashboardAdmin, PermissionDeniedCard } from '../../_lib/dashboard-permissions'

export const dynamic = 'force-dynamic'

export default async function AdminStudentsRoute() {
  if (!(await isDashboardAdmin())) {
    return <PermissionDeniedCard title="Talabalar" />
  }

  return <AdminStudentsPage />
}
