#!/usr/bin/env node
/**
 * telegram-service/prisma/schema.prisma canonical schema'ning (prisma/schema/*.prisma)
 * qat'iy subset'i ekanini tekshiradi:
 *   - har bir enum canonical enum bilan aynan bir xil qiymatlarga ega;
 *   - har bir model canonical'da bor, @@map bir xil;
 *   - har bir scalar/enum maydon canonical'da xuddi shu tur, optional/list va @map bilan bor.
 * Relation maydonlari solishtirilmaydi (subset'da relation shakli soddalashtirilgan bo'lishi mumkin).
 *
 * Ishlatish: node scripts/check-telegram-prisma-schema.mjs  (xato bo'lsa exit code 1)
 */
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const canonicalDir = join(projectRoot, "prisma", "schema")
const subsetPath = join(projectRoot, "telegram-service", "prisma", "schema.prisma")

const SCALAR_TYPES = new Set(["String", "Int", "BigInt", "Float", "Decimal", "Boolean", "DateTime", "Json", "Bytes"])

function stripComments(source) {
  return source
    .split(/\r?\n/)
    .map((line) => {
      let inString = false
      for (let index = 0; index < line.length; index += 1) {
        const char = line[index]
        if (char === '"' && line[index - 1] !== "\\") inString = !inString
        if (!inString && char === "/" && line[index + 1] === "/") return line.slice(0, index)
      }
      return line
    })
    .join("\n")
}

export function parsePrismaSchema(source) {
  const enums = new Map()
  const models = new Map()
  const blockPattern = /\b(enum|model)\s+(\w+)\s*\{([^}]*)\}/g
  const cleaned = stripComments(source)
  let match

  while ((match = blockPattern.exec(cleaned))) {
    const [, kind, name, body] = match
    const lines = body
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)

    if (kind === "enum") {
      enums.set(
        name,
        lines.filter((line) => !line.startsWith("@@")).map((line) => line.split(/\s+/)[0])
      )
      continue
    }

    const fields = new Map()
    let tableMap = null
    for (const line of lines) {
      if (line.startsWith("@@")) {
        const mapMatch = line.match(/^@@map\(\s*"([^"]+)"\s*\)/)
        if (mapMatch) tableMap = mapMatch[1]
        continue
      }
      const fieldMatch = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/)
      if (!fieldMatch) continue
      const [, fieldName, baseType, list, optional, rest] = fieldMatch
      const columnMap = rest.match(/@map\(\s*"([^"]+)"\s*\)/)
      fields.set(fieldName, {
        baseType,
        list: Boolean(list),
        optional: Boolean(optional),
        columnMap: columnMap ? columnMap[1] : null,
        isRelation: rest.includes("@relation"),
      })
    }
    models.set(name, { fields, tableMap })
  }

  return { enums, models }
}

function loadCanonicalSchema() {
  const files = readdirSync(canonicalDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".prisma"))
    .map((entry) => join(canonicalDir, entry.name))
    .sort()
  return parsePrismaSchema(files.map((file) => readFileSync(file, "utf8")).join("\n"))
}

export function compareSchemas(canonical, subset) {
  const problems = []

  for (const [enumName, values] of subset.enums) {
    const canonicalValues = canonical.enums.get(enumName)
    if (!canonicalValues) {
      problems.push(`enum ${enumName}: canonical schema'da yo'q`)
      continue
    }
    const missing = canonicalValues.filter((value) => !values.includes(value))
    const extra = values.filter((value) => !canonicalValues.includes(value))
    if (missing.length > 0) problems.push(`enum ${enumName}: yetishmayotgan qiymatlar: ${missing.join(", ")}`)
    if (extra.length > 0) problems.push(`enum ${enumName}: canonical'da yo'q qiymatlar: ${extra.join(", ")}`)
  }

  for (const [modelName, model] of subset.models) {
    const canonicalModel = canonical.models.get(modelName)
    if (!canonicalModel) {
      problems.push(`model ${modelName}: canonical schema'da yo'q`)
      continue
    }
    if (model.tableMap !== canonicalModel.tableMap) {
      problems.push(`model ${modelName}: @@map farqli (${model.tableMap ?? "-"} != ${canonicalModel.tableMap ?? "-"})`)
    }

    for (const [fieldName, field] of model.fields) {
      const isScalarOrEnum = SCALAR_TYPES.has(field.baseType) || subset.enums.has(field.baseType)
      if (!isScalarOrEnum || field.isRelation) continue

      const canonicalField = canonicalModel.fields.get(fieldName)
      if (!canonicalField) {
        problems.push(`model ${modelName}.${fieldName}: canonical modelda yo'q`)
        continue
      }
      const describe = (value) => `${value.baseType}${value.list ? "[]" : ""}${value.optional ? "?" : ""}`
      if (
        canonicalField.baseType !== field.baseType ||
        canonicalField.list !== field.list ||
        canonicalField.optional !== field.optional
      ) {
        problems.push(`model ${modelName}.${fieldName}: tur farqli (${describe(field)} != canonical ${describe(canonicalField)})`)
      }
      if (canonicalField.columnMap !== field.columnMap) {
        problems.push(`model ${modelName}.${fieldName}: @map farqli`)
      }
    }
  }

  return problems
}

function main() {
  const canonical = loadCanonicalSchema()
  const subset = parsePrismaSchema(readFileSync(subsetPath, "utf8"))
  const problems = compareSchemas(canonical, subset)

  if (problems.length > 0) {
    console.error("[telegram-schema] telegram-service/prisma/schema.prisma canonical schema bilan mos emas:")
    for (const problem of problems) console.error(`  - ${problem}`)
    console.error("[telegram-schema] prisma/schema/*.prisma ga moslab yangilang.")
    process.exit(1)
  }

  console.log(
    `[telegram-schema] OK: ${subset.enums.size} enum va ${subset.models.size} model canonical schema bilan mos`
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
