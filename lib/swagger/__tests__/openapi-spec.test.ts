import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { openApiSpec } from "../openapi-spec"

describe("openApiSpec", () => {
  it("documents only routes and methods that exist", () => {
    const missing: string[] = []
    for (const [route, item] of Object.entries(openApiSpec.paths)) {
      const file = path.join(process.cwd(), "app/api", route.replace(/\{(\w+)\}/g, "[$1]"), "route.ts")
      const source = existsSync(file) ? readFileSync(file, "utf8") : ""
      for (const method of Object.keys(item ?? {})) {
        const name = method.toUpperCase()
        if (!new RegExp(`export (async function|const) ${name}\\b`).test(source)) missing.push(`${name} ${route}`)
      }
    }
    expect(missing).toEqual([])
  })

  it("resolves every $ref", () => {
    const refs = [...JSON.stringify(openApiSpec).matchAll(/"\$ref":"#\/([^"]+)"/g)].map((match) => match[1])
    const broken = refs.filter(
      (ref) => ref.split("/").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], openApiSpec) === undefined
    )
    expect(refs.length).toBeGreaterThan(0)
    expect(broken).toEqual([])
  })

  it("names the task list and its filters like the API does", () => {
    const get = openApiSpec.paths["/tasks"]?.get
    const names = (get?.parameters ?? []).map((parameter) => ("name" in parameter ? parameter.name : ""))
    expect(names).toEqual(expect.arrayContaining(["done", "from", "to", "offset"]))
    expect(JSON.stringify(get?.responses)).toContain('"tasks":{"type":"array"')
  })
})
