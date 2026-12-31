import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { ROLE_ACTIONS, ROLE_RESOURCES } from "@/lib/server/custom-roles-core"
import { ENFORCED_ROLE_ACTIONS, isRoleActionEnforced, toggleRoleAction } from "@/lib/shared/role-permissions"

/** Ruxsat nomlari tekshirilmaydi, faqat e'lon qilinadi yoki tarjima qilinadi */
const NOT_CHECKS = ["custom-roles-core.ts", "role-permissions.ts", "api-error-text.ts", "openapi-spec.ts", "RolesSettings.tsx"]

/** Resurs yoki amal nomi o'zgaruvchidan keladi, shuning uchun matndan topilmaydi */
const DYNAMIC_CHECKS = new Set([
  "deal_stages:view", // app/api/pipelines/[id]/stages/route.ts
  "reports:export", // components/settings/ReportBuilder.tsx
])

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "__tests__" || entry.name === "node_modules") return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) && !NOT_CHECKS.includes(entry.name) ? [path] : []
  })
}

function findPermissionChecks(): Set<string> {
  const resource = `(${ROLE_RESOURCES.join("|")})`
  const action = `(${[...ROLE_ACTIONS].sort((a, b) => b.length - a.length).join("|")})`
  const patterns = [
    `["'\`]${resource}:${action}["'\`]`,
    `["']${resource}["'],\\s*["']${action}["']`,
    `resource: ["']${resource}["'],\\s*action: ["']${action}["']`,
    `[pP]ermissions?(?:Data)?\\??\\.${resource}\\??\\.${action}\\b`,
  ].map((pattern) => new RegExp(pattern, "g"))

  const found = new Set<string>()
  for (const path of ["app", "lib", "components"].flatMap(sourceFiles)) {
    let source = readFileSync(path, "utf8")
    // Bu faylning boshida barcha nomlar e'lon qilingan, tekshiruvlar esa pastda
    if (path.endsWith(join("server", "permissions.ts"))) source = source.slice(source.indexOf("export function hasPermission"))
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) found.add(`${match[1]}:${match[2]}`)
    }
  }
  return found
}

describe("role permissions shown in the matrix", () => {
  it("match the permissions the code really checks", () => {
    const listed = Object.entries(ENFORCED_ROLE_ACTIONS).flatMap(([resource, actions]) =>
      actions.map((action) => `${resource}:${action}`)
    )
    const found = findPermissionChecks()

    expect([...found].filter((check) => !listed.includes(check)).sort()).toEqual([])
    expect(listed.filter((check) => !found.has(check) && !DYNAMIC_CHECKS.has(check)).sort()).toEqual([])
  })
})

describe("toggleRoleAction", () => {
  it("turns view on together with any other action", () => {
    expect(toggleRoleAction("deals", { view: false, edit: false }, "edit")).toEqual({ view: true, edit: true })
  })

  it("turns the dependent actions off together with view but keeps a stored action the matrix does not show", () => {
    expect(isRoleActionEnforced("deals", "create_all")).toBe(false)
    expect(toggleRoleAction("deals", { view: true, edit: true, view_all: true, create_all: true }, "view")).toEqual({
      view: false,
      edit: false,
      view_all: false,
      create_all: true,
    })
  })

  it("turns only the clicked action off otherwise", () => {
    expect(toggleRoleAction("deals", { view: true, edit: true, delete: true }, "edit")).toEqual({
      view: true,
      edit: false,
      delete: true,
    })
  })
})
