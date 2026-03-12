import { AsyncLocalStorage } from "node:async_hooks"

export interface DbRequestScope {
  workspaceId: string
}

const dbRequestScopeStorage = new AsyncLocalStorage<DbRequestScope | null>()

export function runWithDbRequestScope<T>(
  scope: DbRequestScope,
  callback: () => Promise<T>
): Promise<T> {
  return dbRequestScopeStorage.run(scope, callback)
}

export function enterDbRequestScope(scope: DbRequestScope | null): void {
  dbRequestScopeStorage.enterWith(scope)
}

export function clearDbRequestScope(): void {
  dbRequestScopeStorage.enterWith(null)
}

export function getDbRequestScope(): DbRequestScope | null {
  const scope = dbRequestScopeStorage.getStore()
  return scope?.workspaceId ? scope : null
}
