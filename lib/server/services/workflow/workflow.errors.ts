/**
 * Workflow servisining domen xatolari.
 * Route'lar `WorkflowServiceError.status` bo'yicha mos HTTP javobni qaytaradi.
 */
export type WorkflowServiceErrorStatus = 400 | 403 | 404 | 409

export class WorkflowServiceError extends Error {
  readonly status: WorkflowServiceErrorStatus

  constructor(status: WorkflowServiceErrorStatus, message: string) {
    super(message)
    this.name = "WorkflowServiceError"
    this.status = status
  }
}

export function isWorkflowServiceError(error: unknown): error is WorkflowServiceError {
  return error instanceof WorkflowServiceError
}

/**
 * Runtime'da node bajarilmay o'tkazib yuborilishi kerakligini bildiradi
 * (masalan qo'llab-quvvatlanmaydigan legacy node yoki workspace'dan chiqqan xodim).
 * Executor qadamni "skipped" sifatida (xato matni bilan) yozadi va keyingi node'ga o'tadi.
 */
export class WorkflowNodeSkippedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "WorkflowNodeSkippedError"
  }
}
