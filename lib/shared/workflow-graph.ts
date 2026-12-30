import type { JsonObject } from "@/lib/shared/json"

interface WorkflowGraphNode {
  id: string
  type: string
  config: JsonObject
  nextNodes: string[]
}

const BRANCH_CONFIG_KEYS: Readonly<Record<string, readonly string[]>> = {
  condition: ["trueNodeId", "falseNodeId"],
  approval: ["rejectNodeId"],
}

/**
 * Qadamning tarmog'i: 0 — "ha" / tasdiqlandi, 1 — "yo'q" / rad etildi.
 * `nextNodes` bo'sh tarmoqni saqlay olmaydi (faqat "yo'q" tanlansa u 0-o'ringa tushadi),
 * shuning uchun avval config'da tanlangan ID'ga qaraladi, u bo'lmasa — o'rniga.
 */
export function getBranchNodeId(node: WorkflowGraphNode, branch: 0 | 1): string | null {
  const [first, second] = (BRANCH_CONFIG_KEYS[node.type] ?? []).map((key) => {
    const id = node.config[key]
    return typeof id === "string" && node.nextNodes.includes(id) ? id : null
  })

  if (node.type === "condition" && (first || second)) {
    return (branch === 0 ? first : second) ?? null
  }
  if (node.type === "approval" && first) {
    return branch === 1 ? first : (node.nextNodes.find((id) => id !== first) ?? null)
  }
  return node.nextNodes[branch] ?? null
}

/** Qadam ID'larini almashtiradi: `nextNodes` va config'dagi tarmoq havolalari ham yangi ID'ga o'tadi. */
export function replaceNodeIds<T extends WorkflowGraphNode>(nodes: T[], newIds: ReadonlyMap<string, string>): T[] {
  const resolve = (id: string): string => newIds.get(id) ?? id

  return nodes.map((node) => {
    const config: JsonObject = { ...node.config }
    for (const key of BRANCH_CONFIG_KEYS[node.type] ?? []) {
      const id = config[key]
      if (typeof id === "string") {
        config[key] = resolve(id)
      }
    }
    return { ...node, id: resolve(node.id), config, nextNodes: node.nextNodes.map(resolve) }
  })
}

/**
 * Qadamlarni ro'yxat tartibida bog'laydi. Tarmoq boshi bo'lgan qadamga oldingi qadamdan
 * o'tilmaydi — aks holda "ha" tarmog'i tugagach "yo'q" tarmog'i ham bajarilib ketadi.
 */
export function synchronizeNextNodes<T extends WorkflowGraphNode>(nodes: T[]): T[] {
  const nodeIds = new Set(nodes.map((node) => node.id))
  const getBranchTargets = (node: T): string[] =>
    (BRANCH_CONFIG_KEYS[node.type] ?? [])
      .map((key) => node.config[key])
      .filter((id): id is string => typeof id === "string" && id !== node.id && nodeIds.has(id))
  const branchTargets = new Set(nodes.flatMap(getBranchTargets))

  return nodes.map((node, index) => {
    const nextInList = nodes[index + 1]?.id
    const sequential = node.type !== "condition" && nextInList && !branchTargets.has(nextInList) ? [nextInList] : []
    return { ...node, nextNodes: [...sequential, ...getBranchTargets(node)] }
  })
}
