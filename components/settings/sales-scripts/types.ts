export const SCRIPT_NODE_TYPES = [
  "question",
  "instruction",
  "objection_handler",
  "close",
] as const

export type ScriptNodeType = (typeof SCRIPT_NODE_TYPES)[number]

export interface ScriptOptionDraft {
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

/** O'chirilgan qadamga havola qolmaydi: keyingi qadamlar uning oldingisiga ulanadi, variantlar "Tanlanmagan" bo'ladi */
export function removeScriptNode(nodes: ScriptNodeDraft[], nodeId: string): ScriptNodeDraft[] {
  // Boshlang'ich qadam o'chsa, uning birinchi davomi boshlanish bo'ladi, qolganlari shunga ulanadi: skript faqat bitta boshlanishdan ochiladi
  const newParentId =
    nodes.find((node) => node.id === nodeId)?.parentId ?? nodes.find((node) => node.parentId === nodeId)?.id ?? null
  return nodes
    .filter((node) => node.id !== nodeId)
    .map((node, index) => ({
      ...node,
      order: index,
      parentId: node.parentId !== nodeId ? node.parentId : newParentId === node.id ? null : newParentId,
      options: node.options.map((option) => (option.nextNodeId === nodeId ? { label: option.label } : option)),
    }))
}

export function createEmptyScriptNode(order: number, parentId: string | null = null): ScriptNodeDraft {
  return {
    id: createDraftId("script-node"),
    parentId,
    type: "question",
    title: "",
    content: "",
    order,
    options: [],
    tags: [],
  }
}
