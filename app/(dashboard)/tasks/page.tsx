import { TasksPage } from '@/components/tasks/TasksPage'
import { PendingWorkflowRequests } from '@/components/workflows/PendingWorkflowRequests'
import { canOpenDashboardResource, PermissionDeniedCard } from '../_lib/dashboard-permissions'

export default async function Tasks() {
  return (
    <>
      {/* Jarayon so'rovlari xodimning o'ziga yuboriladi, vazifalar huquqiga bog'liq emas */}
      <PendingWorkflowRequests className="mb-4" />
      {(await canOpenDashboardResource('tasks')) ? <TasksPage /> : <PermissionDeniedCard title="Vazifalar" />}
    </>
  )
}
