import { describe, expect, it } from "vitest"

import { getBranchNodeId, synchronizeNextNodes } from "@/lib/shared/workflow-graph"
import type { JsonObject } from "@/lib/shared/json"

function node(id: string, type = "send_notification", config: JsonObject = {}) {
  return { id, type, config, nextNodes: [] as string[] }
}

/** Boshlang'ich qadamdan `branch` bo'yicha bajariladigan qadamlar ketma-ketligi. */
function walk(nodes: ReturnType<typeof node>[], branch: 0 | 1): string[] {
  const visited: string[] = []
  let current = nodes[0]
  while (current) {
    visited.push(current.id)
    const nextId = getBranchNodeId(current, current.type === "condition" || current.type === "approval" ? branch : 0)
    current = nodes.find((item) => item.id === nextId) as ReturnType<typeof node>
  }
  return visited
}

describe("workflow graph", () => {
  it("keeps the two condition branches exclusive", () => {
    const nodes = synchronizeNextNodes([
      node("C", "condition", { trueNodeId: "A1", falseNodeId: "B1" }),
      node("A1"),
      node("A2"),
      node("B1"),
      node("B2"),
    ])

    expect(walk(nodes, 0)).toEqual(["C", "A1", "A2"])
    expect(walk(nodes, 1)).toEqual(["C", "B1", "B2"])
  })

  it("runs a 'no'-only branch only when the condition is false", () => {
    const nodes = synchronizeNextNodes([node("C", "condition", { falseNodeId: "B" }), node("B")])

    expect(walk(nodes, 0)).toEqual(["C"])
    expect(walk(nodes, 1)).toEqual(["C", "B"])
  })

  it("routes a rejected approval to its own branch", () => {
    const nodes = synchronizeNextNodes([
      node("P", "approval", { rejectNodeId: "R" }),
      node("OK"),
      node("R"),
    ])

    expect(walk(nodes, 0)).toEqual(["P", "OK"])
    expect(walk(nodes, 1)).toEqual(["P", "R"])

    const rejectOnly = synchronizeNextNodes([node("P", "approval", { rejectNodeId: "R" }), node("R")])
    expect(walk(rejectOnly, 0)).toEqual(["P"])
    expect(walk(rejectOnly, 1)).toEqual(["P", "R"])
  })

  it("ignores a removed branch target and falls back to positions without config", () => {
    const [condition] = synchronizeNextNodes([node("C", "condition", { trueNodeId: "gone" }), node("A")])
    expect(condition.nextNodes).toEqual([])
    expect(getBranchNodeId({ ...node("C", "condition"), nextNodes: ["A", "B"] }, 1)).toBe("B")
  })
})
