import { bumpDashboardCacheVersion, invalidateCache } from "@/lib/server/cache"
import { OrgStructureValidationError } from "./org-structure.errors"
import * as repository from "./org-structure.repository"
import type {
  OrgStructureMemberRecord,
  OrgStructureSnapshot,
  OrgUnitCreateInput,
  OrgUnitRecord,
  OrgUnitTreeNode,
  OrgUnitUpdateInput,
} from "./org-structure.types"

function buildTree(units: OrgUnitRecord[]): OrgUnitTreeNode[] {
  const nodeMap = new Map<string, OrgUnitTreeNode>()
  const roots: OrgUnitTreeNode[] = []

  for (const unit of units) {
    nodeMap.set(unit.id, { ...unit, children: [] })
  }

  for (const unit of units) {
    const node = nodeMap.get(unit.id)
    if (!node) continue

    if (unit.parentId) {
      const parent = nodeMap.get(unit.parentId)
      if (parent) {
        parent.children.push(node)
        continue
      }
    }

    roots.push(node)
  }

  const sortNodes = (nodes: OrgUnitTreeNode[]) => {
    nodes.sort((left, right) => {
      if (left.sortOrder !== right.sortOrder) {
        return left.sortOrder - right.sortOrder
      }
      return left.name.localeCompare(right.name)
    })

    for (const node of nodes) {
      sortNodes(node.children)
    }
  }

  sortNodes(roots)
  return roots
}

function isDescendant(units: OrgUnitRecord[], orgUnitId: string, nextParentId: string | null): boolean {
  if (!nextParentId) {
    return false
  }

  const parentMap = new Map(units.map((unit) => [unit.id, unit.parentId]))
  let cursor: string | null = nextParentId

  while (cursor) {
    if (cursor === orgUnitId) {
      return true
    }
    cursor = parentMap.get(cursor) ?? null
  }

  return false
}

function ensureMemberExists(members: OrgStructureMemberRecord[], userId: string | null | undefined): void {
  if (!userId) {
    return
  }
  if (!members.some((member) => member.userId === userId)) {
    throw new OrgStructureValidationError("Manager workspace a'zosi emas")
  }
}

function normalizeUnitName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("uz-UZ")
}

/** Bir joydagi bir xil nomlar xodim, voronka va rahbar tanlovlarida farqlanmaydi */
function ensureUniqueSiblingName(
  units: OrgUnitRecord[],
  candidate: { id?: string; name: string; parentId?: string | null }
): void {
  const name = normalizeUnitName(candidate.name)
  const isTaken = units.some(
    (unit) =>
      unit.id !== candidate.id &&
      unit.parentId === (candidate.parentId ?? null) &&
      normalizeUnitName(unit.name) === name
  )
  if (isTaken) {
    throw new OrgStructureValidationError("Shu joyda bunday nomli filial yoki bo'lim allaqachon bor. Boshqa nom kiriting.")
  }
}

function validateCreateInput(
  units: OrgUnitRecord[],
  members: OrgStructureMemberRecord[],
  input: OrgUnitCreateInput
): OrgUnitCreateInput {
  ensureMemberExists(members, input.managerUserId)
  if (input.type === "ROOT") {
    throw new OrgStructureValidationError("Workspace asosiy tuzilmasi tizim tomonidan boshqariladi")
  }

  const rootUnit = units.find((unit) => unit.type === "ROOT") ?? null

  if (input.type === "BRANCH") {
    return { ...input, parentId: rootUnit?.id ?? null }
  }

  if (input.type === "DEPARTMENT") {
    if (input.branchId) {
      const parent = units.find((unit) => unit.compatibility.branchId === input.branchId)
      if (!parent || parent.type !== "BRANCH") {
        throw new OrgStructureValidationError("Bo'lim uchun mos filial topilmadi")
      }

      return {
        ...input,
        parentId: parent.id,
      }
    }

    const parent = input.parentId ? units.find((unit) => unit.id === input.parentId) ?? null : rootUnit
    if (parent && parent.type !== "ROOT" && parent.type !== "BRANCH") {
      throw new OrgStructureValidationError("Bo'lim faqat asosiy tuzilma yoki filial ichida bo'lishi mumkin")
    }

    return {
      ...input,
      parentId: parent?.id ?? null,
    }
  }

  if (input.parentId && !units.some((unit) => unit.id === input.parentId)) {
    throw new OrgStructureValidationError("Tanlangan joylashuv topilmadi")
  }

  return {
    ...input,
    parentId: input.parentId ?? rootUnit?.id ?? null,
  }
}

function validateUpdateInput(
  units: OrgUnitRecord[],
  members: OrgStructureMemberRecord[],
  existing: OrgUnitRecord,
  input: OrgUnitUpdateInput
): OrgUnitUpdateInput {
  // Forma hozirgi rahbarni qayta yuboradi: u jamoadan chiqqan bo'lsa ham bo'limni tahrirlash mumkin bo'lsin
  if (input.managerUserId !== existing.managerUserId) {
    ensureMemberExists(members, input.managerUserId)
  }
  const rootUnit = units.find((unit) => unit.type === "ROOT") ?? null

  if (existing.type === "ROOT") {
    if (input.parentId !== undefined && input.parentId !== null) {
      throw new OrgStructureValidationError("Workspace asosiy tuzilmasi boshqa tuzilma ichiga ko'chirilmaydi")
    }
    return {
      ...input,
      parentId: null,
      isActive: true,
    }
  }

  if (input.parentId !== undefined) {
    if (existing.type === "BRANCH") {
      return {
        ...input,
        parentId: rootUnit?.id ?? null,
      }
    }
    if (isDescendant(units, existing.id, input.parentId)) {
      throw new OrgStructureValidationError("Tuzilma o'z ichiga ko'chirilishi mumkin emas")
    }
    if (existing.type === "DEPARTMENT" && input.branchId === undefined) {
      const parent = units.find((unit) => unit.id === input.parentId)
      return { ...input, branchId: parent?.compatibility.branchId ?? null }
    }
  }

  if (existing.type === "DEPARTMENT" && input.branchId !== undefined) {
    if (input.branchId === null) {
      return {
        ...input,
        parentId: rootUnit?.id ?? null,
      }
    }

    const branchNode = units.find((unit) => unit.compatibility.branchId === input.branchId)
    if (!branchNode || branchNode.type !== "BRANCH") {
      throw new OrgStructureValidationError("Bo'lim uchun mos filial topilmadi")
    }
    return {
      ...input,
      parentId: branchNode.id,
    }
  }

  return input
}

class OrgStructureService {
  async listSnapshot(workspaceId: string): Promise<OrgStructureSnapshot> {
    await repository.ensureCompatibilityBackfill(workspaceId)
    const [workspace, flatUnits, members] = await Promise.all([
      repository.getOrgStructureWorkspace(workspaceId),
      repository.listOrgUnits({ workspaceId, includeInactive: true }),
      repository.listOrgStructureMembers(workspaceId),
    ])

    return {
      workspace,
      units: buildTree(flatUnits),
      flatUnits,
      members,
    }
  }

  async getById(workspaceId: string, orgUnitId: string): Promise<OrgUnitRecord | null> {
    await repository.ensureCompatibilityBackfill(workspaceId)
    return repository.findOrgUnitById(workspaceId, orgUnitId)
  }

  async create(input: OrgUnitCreateInput): Promise<OrgUnitRecord> {
    const snapshot = await this.listSnapshot(input.workspaceId)
    const validated = validateCreateInput(snapshot.flatUnits, snapshot.members, input)
    ensureUniqueSiblingName(snapshot.flatUnits, validated)
    const orgUnit = await repository.createOrgUnit(validated)
    await this.invalidateCaches(input.workspaceId)
    return orgUnit
  }

  /**
   * Voronkalar ro'yxati bo'lim nomini saqlaydi va bo'limning standart voronkasini faqat qayta qurilganda yaratadi.
   * Bosh sahifa filiallar nomi va natijasini ko'rsatadi.
   */
  private async invalidateCaches(workspaceId: string): Promise<void> {
    await Promise.all([invalidateCache(`pipelines:${workspaceId}`), bumpDashboardCacheVersion(workspaceId)])
  }

  async update(workspaceId: string, orgUnitId: string, input: OrgUnitUpdateInput): Promise<OrgUnitRecord | null> {
    const snapshot = await this.listSnapshot(workspaceId)
    const existing = snapshot.flatUnits.find((unit) => unit.id === orgUnitId)
    if (!existing) {
      return null
    }
    const validated = validateUpdateInput(snapshot.flatUnits, snapshot.members, existing, input)
    const name = validated.name ?? existing.name
    const parentId = validated.parentId !== undefined ? validated.parentId : existing.parentId
    // Eski takror nomli bo'limning rahbari yoki tartibini o'zgartirish bloklanmasin
    if (parentId !== existing.parentId || normalizeUnitName(name) !== normalizeUnitName(existing.name)) {
      ensureUniqueSiblingName(snapshot.flatUnits, { id: existing.id, name, parentId })
    }
    const orgUnit = await repository.updateOrgUnit(workspaceId, orgUnitId, validated)
    await this.invalidateCaches(workspaceId)
    return orgUnit
  }

  async delete(workspaceId: string, orgUnitId: string): Promise<boolean> {
    await repository.ensureCompatibilityBackfill(workspaceId)
    const deleted = await repository.deleteOrgUnit(workspaceId, orgUnitId)
    await this.invalidateCaches(workspaceId)
    return deleted
  }

  async assignManager(workspaceId: string, orgUnitId: string, managerUserId: string | null): Promise<OrgUnitRecord | null> {
    const snapshot = await this.listSnapshot(workspaceId)
    ensureMemberExists(snapshot.members, managerUserId)
    return repository.assignOrgUnitManager({
      workspaceId,
      orgUnitId,
      managerUserId,
    })
  }

  async resolveMembershipOrgUnitId(
    workspaceId: string,
    branchId: string | null,
    departmentId: string | null
  ): Promise<string | null> {
    await repository.ensureCompatibilityBackfill(workspaceId)
    return repository.resolveOrgUnitIdForMembership(workspaceId, branchId, departmentId)
  }

  async getWorkspaceRootOrgUnitId(workspaceId: string): Promise<string | null> {
    await repository.ensureCompatibilityBackfill(workspaceId)
    return repository.resolveOrgUnitIdForMembership(workspaceId, null, null)
  }

  async resolveManagerUserId(
    workspaceId: string,
    orgUnitId: string | null
  ): Promise<string | null> {
    if (!orgUnitId) {
      return null
    }

    const snapshot = await this.listSnapshot(workspaceId)
    const unitMap = new Map(snapshot.flatUnits.map((unit) => [unit.id, unit]))
    let cursor = orgUnitId

    while (cursor) {
      const unit = unitMap.get(cursor)
      if (!unit) {
        return null
      }
      if (unit.managerUserId) {
        return unit.managerUserId
      }
      cursor = unit.parentId ?? ""
    }

    return null
  }

  async isOrgUnitInScope(
    workspaceId: string,
    viewerOrgUnitId: string | null,
    targetOrgUnitId: string | null
  ): Promise<boolean> {
    if (!targetOrgUnitId) {
      return true
    }
    if (!viewerOrgUnitId) {
      return false
    }
    if (viewerOrgUnitId === targetOrgUnitId) {
      return true
    }

    const snapshot = await this.listSnapshot(workspaceId)
    const parentMap = new Map(snapshot.flatUnits.map((unit) => [unit.id, unit.parentId]))
    let cursor = parentMap.get(targetOrgUnitId) ?? null

    while (cursor) {
      if (cursor === viewerOrgUnitId) {
        return true
      }
      cursor = parentMap.get(cursor) ?? null
    }

    return false
  }

  async listScopedOrgUnitIds(
    workspaceId: string,
    rootOrgUnitId: string | null
  ): Promise<string[]> {
    if (!rootOrgUnitId) {
      return []
    }

    const snapshot = await this.listSnapshot(workspaceId)
    const childrenByParent = new Map<string, string[]>()

    for (const unit of snapshot.flatUnits) {
      const parentId = unit.parentId ?? ""
      const siblings = childrenByParent.get(parentId) ?? []
      siblings.push(unit.id)
      childrenByParent.set(parentId, siblings)
    }

    const scopedIds: string[] = []
    const queue = [rootOrgUnitId]
    const visited = new Set<string>()

    while (queue.length > 0) {
      const currentId = queue.shift()
      if (!currentId || visited.has(currentId)) {
        continue
      }

      visited.add(currentId)
      scopedIds.push(currentId)

      for (const childId of childrenByParent.get(currentId) ?? []) {
        if (!visited.has(childId)) {
          queue.push(childId)
        }
      }
    }

    return scopedIds
  }
}

export const orgStructureService = new OrgStructureService()
