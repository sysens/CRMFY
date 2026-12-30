import { TasksPage } from '@/components/tasks/TasksPage'
import { PendingWorkflowRequests } from '@/components/workflows/PendingWorkflowRequests'

export default function Tasks() {
  return (
    <>
      <PendingWorkflowRequests className="mb-4" />
      <TasksPage />
    </>
  )
}
