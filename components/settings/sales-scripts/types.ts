export const SCRIPT_NODE_TYPES = [
  "question",
  "instruction",
  "objection_handler",
  "close",
] as const

export type ScriptNodeType = (typeof SCRIPT_NODE_TYPES)[number]

export interface ScriptOptionDraft {
  id: string
  label: string
  nextNodeId?: string
}

export interface ScriptNodeDraft {
  id: string
  parentId: string | null
  type: ScriptNodeType
  title: string
  content: string
  order: number
  options: ScriptOptionDraft[]
  tags: string[]
}

export interface SalesScriptRecord {
  id: string
  name: string
  description: string | null
  isActive: boolean
  nodes: ScriptNodeDraft[]
}

export interface SalesScriptsResponse {
  scripts?: SalesScriptRecord[]
  script?: SalesScriptRecord
  error?: string
}

function fallbackDraftId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function createDraftId(prefix: string): string {
  const cryptoObject = globalThis.crypto
  if (cryptoObject && typeof cryptoObject.randomUUID === "function") {
    return `${prefix}-${cryptoObject.randomUUID()}`
  }
  return fallbackDraftId(prefix)
}

export function createEmptyScriptNode(order: number): ScriptNodeDraft {
  return {
    id: createDraftId("script-node"),
    parentId: null,
    type: "question",
    title: "",
    content: "",
    order,
    options: [],
    tags: [],
  }
}
