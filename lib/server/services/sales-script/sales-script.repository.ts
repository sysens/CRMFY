import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import type { SalesScriptCreateInput, SalesScriptListFilters, SalesScriptNodeInput, SalesScriptUpdateInput } from "./sales-script.types"

function mapNodeCreateInput(scriptId: string, node: SalesScriptNodeInput, index: number) {
  return {
    ...(node.id ? { id: node.id } : {}),
    scriptId,
    parentId: node.parentId ?? null,
    type: node.type,
    title: node.title,
    content: node.content,
    order: node.order ?? index,
    options: node.options ? (node.options as Prisma.InputJsonValue) : Prisma.JsonNull,
    tags: node.tags ?? [],
  }
}

function mapNestedNodeCreateInput(node: SalesScriptNodeInput, index: number) {
  return {
    ...(node.id ? { id: node.id } : {}),
    parentId: node.parentId ?? null,
    type: node.type,
    title: node.title,
    content: node.content,
    order: node.order ?? index,
    options: node.options ? (node.options as Prisma.InputJsonValue) : Prisma.JsonNull,
    tags: node.tags ?? [],
  }
}

export function findSalesScripts(filters: SalesScriptListFilters) {
  return prisma.salesScript.findMany({
    where: {
      workspaceId: filters.workspaceId,
      ...(filters.activeOnly ? { isActive: true } : {}),
    },
    include: { nodes: { orderBy: { order: "asc" } } },
    orderBy: { createdAt: "desc" },
  })
}

export function findSalesScriptById(workspaceId: string, id: string) {
  return prisma.salesScript.findFirst({
    where: { id, workspaceId },
    include: { nodes: { orderBy: { order: "asc" } } },
  })
}

export function createSalesScript(input: SalesScriptCreateInput) {
  const { workspaceId, name, description, isActive = true, nodes = [] } = input

  return prisma.salesScript.create({
    data: {
      workspaceId,
      name,
      description,
      isActive,
      nodes: {
        create: nodes.map((node, index) => mapNestedNodeCreateInput(node, index)),
      },
    },
    include: { nodes: { orderBy: { order: "asc" } } },
  })
}

export async function updateSalesScript(workspaceId: string, id: string, input: SalesScriptUpdateInput) {
  const { name, description, isActive, nodes } = input

  return prisma.$transaction(async (tx) => {
    await tx.salesScript.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      },
    })

    if (nodes !== undefined) {
      await tx.scriptNode.deleteMany({ where: { scriptId: id } })
      for (const [index, node] of nodes.entries()) {
        await tx.scriptNode.create({
          data: mapNodeCreateInput(id, node, index),
        })
      }
    }

    return tx.salesScript.findFirst({
      where: { id, workspaceId },
      include: { nodes: { orderBy: { order: "asc" } } },
    })
  })
}

export function deleteSalesScript(id: string) {
  return prisma.salesScript.delete({ where: { id } })
}
