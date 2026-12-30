import { CustomFieldType } from "@/lib/shared/prisma-enums"
import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { AuditAction, recordAuditLog } from "@/lib/server/audit-logger"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import {
  findInUseRemovedSelectOptions,
  normalizeCustomFieldOptions,
} from "@/lib/server/custom-fields"
import { isServiceTypeAllowedForEntity } from "@/lib/server/custom-field-service-types"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, conflict, forbidden, jsonSuccess, notFound } from "@/lib/server/responses"

interface CustomFieldUpdateData {
  label?: string
  required?: boolean
  order?: number
  optionsJson?: string[]
  serviceTypeId?: string
}

const updateSchema = z.object({
  label: z.string().trim().min(1, "Maydon nomini kiriting").optional(),
  required: z.boolean().optional(),
  order: z.number().int().optional(),
  options: z.array(z.string()).optional(),
  serviceTypeId: z.string().trim().min(1).max(191).optional(),
})

export const PATCH = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: { id: string }) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const id = params?.id
  if (!id) return notFound("Maydon topilmadi")

  const parsed = updateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0].message,parsed.error.flatten() as Record<string, unknown>)
  }

  const definition = await prisma.customFieldDefinition.findUnique({
    where: { id },
    include: { serviceType: true },
  })
  if (!definition || definition.workspaceId !== auth.workspace.id) return notFound("Maydon topilmadi")

  const normalizedOptions = parsed.data.options
    ? normalizeCustomFieldOptions(parsed.data.options)
    : undefined

  if (
    normalizedOptions &&
    normalizedOptions.length > 0 &&
    !(definition.type === CustomFieldType.single_select || definition.type === CustomFieldType.multi_select)
  ) {
    return badRequest("Variantlar faqat tanlov maydonlariga kiritiladi")
  }

  if (
    normalizedOptions &&
    normalizedOptions.length === 0 &&
    (definition.type === CustomFieldType.single_select || definition.type === CustomFieldType.multi_select)
  ) {
    return badRequest("Tanlov maydonlari uchun variantlar kerak")
  }

  const updateData: CustomFieldUpdateData = {
    label: parsed.data.label ?? undefined,
    required: parsed.data.required ?? undefined,
    order: parsed.data.order ?? undefined,
  }

  if (normalizedOptions) {
    const inUseRemovedOptions = await findInUseRemovedSelectOptions({
      fieldId: definition.id,
      nextOptions: normalizedOptions,
    })
    if (inUseRemovedOptions.length > 0) {
      return conflict(`Quyidagi variantlar allaqachon ishlatilgan: ${inUseRemovedOptions.join(", ")}`)
    }
    updateData.optionsJson = normalizedOptions
  }

  if (parsed.data.serviceTypeId) {
    const serviceType = await prisma.serviceType.findFirst({
      where: {
        id: parsed.data.serviceTypeId,
        workspaceId: auth.workspace.id,
      },
      select: { id: true, key: true },
    })
    if (!serviceType) {
      return badRequest("Xizmat yo'nalishi topilmadi")
    }
    if (
      !isServiceTypeAllowedForEntity({
        entityType: definition.entityType,
        serviceTypeKey: serviceType.key,
      })
    ) {
      return badRequest("Tanlangan xizmat yo'nalishi bu bo'lim uchun mos emas")
    }
    updateData.serviceTypeId = serviceType.id
  }

  try {
    const updated = await prisma.customFieldDefinition.update({
      where: { id: id },
      data: updateData,
      include: {
        serviceType: true,
      },
    })

    return jsonSuccess({ definition: updated })
  } catch (err) {
    const prismaError = err as Error & { code?: string }
    if (prismaError.code === "P2002") {
      return conflict("Bu xizmat yo'nalishida shunday nomli maydon allaqachon bor")
    }
    throw err
  }
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext, params?: { id: string }) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const id = params?.id
  if (!id) return notFound("Maydon topilmadi")

  const workspaceId = auth.workspace.id
  const definition = await prisma.customFieldDefinition.findUnique({
    where: { id },
  })
  if (!definition || definition.workspaceId !== workspaceId) return notFound("Maydon topilmadi")

  // Qiymatlar qaytarib bo'lmas tarzda o'chiriladi — shuning uchun audit yozuvi bilan
  // bitta tranzaksiyada (audit yozilmasa o'chirish ham bekor bo'ladi).
  const removedValues = await prisma.$transaction(async (tx: TransactionClient) => {
    const deletedValues = await tx.customFieldValue.deleteMany({ where: { fieldId: id, workspaceId } })
    await tx.customFieldDefinition.delete({ where: { id } })

    await recordAuditLog({
      workspaceId,
      userId: auth.user.id,
      action: AuditAction.DELETE,
      entityType: "custom_field_definition",
      entityId: id,
      req,
      payload: {
        label: definition.label,
        key: definition.key,
        entityType: definition.entityType,
        type: definition.type,
        serviceTypeId: definition.serviceTypeId,
        required: definition.required,
        valuesRemoved: deletedValues.count,
      },
    }, { db: tx, strict: true })

    return deletedValues.count
  })

  return jsonSuccess({ ok: true, valuesRemoved: removedValues })
})
