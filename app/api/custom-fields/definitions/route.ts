import { CustomFieldEntityType, CustomFieldType } from "@/lib/shared/prisma-enums"
import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import {
  normalizeCustomFieldOptions,
  getCustomFieldDefinitionsForService,
} from "@/lib/server/custom-fields"
import { prisma } from "@/lib/server/db"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { badRequest, conflict, forbidden, jsonSuccess } from "@/lib/server/responses"
import { ensureDefaultServiceTypes } from "@/lib/server/service-types"
import { GENERAL_SERVICE_TYPE_KEY } from "@/lib/service-types"
import { isServiceTypeAllowedForEntity } from "@/lib/server/custom-field-service-types"

const createSchema = z.object({
  entityType: z.nativeEnum(CustomFieldEntityType),
  serviceTypeId: z.string().trim().min(1, "Xizmat yo'nalishini tanlang").max(191),
  key: z.string().regex(/^[\p{L}\p{N}_-]+$/u, "Maydon nomida kamida bitta harf yoki raqam bo'lishi kerak"),
  label: z.string().trim().min(1, "Maydon nomini kiriting"),
  type: z.nativeEnum(CustomFieldType),
  options: z.array(z.string()).optional(),
  required: z.boolean().optional(),
  order: z.number().int().optional(),
})

const querySchema = z.object({
  entityType: z.nativeEnum(CustomFieldEntityType).optional(),
  serviceTypeKey: z.string().trim().min(1).optional(),
  allServiceTypes: z.coerce.boolean().optional(),
})

const ENTITY_RESOURCE_MAP: Record<CustomFieldEntityType, string> = {
  [CustomFieldEntityType.contact]: "contacts",
  [CustomFieldEntityType.deal]: "deals",
  [CustomFieldEntityType.lead]: "leads",
  [CustomFieldEntityType.university]: "universities",
}

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  const url = new URL(req.url)
  const parsedQuery = querySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsedQuery.success) {
    return badRequest("Invalid query", parsedQuery.error.flatten() as Record<string, unknown>)
  }

  const canViewSettings = await hasResourceActionForAuth(auth, "settings", "view")
  const isScopedEntityRequest =
    !!parsedQuery.data.entityType && !parsedQuery.data.allServiceTypes

  if (!canViewSettings && !isScopedEntityRequest) {
    return forbidden("Missing permission: settings:view")
  }

  if (isScopedEntityRequest) {
    const resource = ENTITY_RESOURCE_MAP[parsedQuery.data.entityType!]
    const canViewEntity =
      canViewSettings ||
      (await hasResourceActionForAuth(auth, resource, "view")) ||
      (await hasResourceActionForAuth(auth, resource, "create")) ||
      (await hasResourceActionForAuth(auth, resource, "edit"))

    if (!canViewEntity) {
      return forbidden(`Missing permission: ${resource}:view`)
    }
  }

  await ensureDefaultServiceTypes(auth.workspace.id)

  let definitions
  if (parsedQuery.data.entityType && !parsedQuery.data.allServiceTypes) {
    definitions = await getCustomFieldDefinitionsForService({
      workspaceId: auth.workspace.id,
      entityType: parsedQuery.data.entityType,
      serviceTypeKey: parsedQuery.data.serviceTypeKey ?? GENERAL_SERVICE_TYPE_KEY,
    })
  } else {
    definitions = await prisma.customFieldDefinition.findMany({
      where: {
        workspaceId: auth.workspace.id,
        ...(parsedQuery.data.entityType ? { entityType: parsedQuery.data.entityType } : {}),
        deletedAt: null,
      },
      include: {
        serviceType: true,
      },
      orderBy: [
        { serviceType: { name: "asc" } },
        { entityType: "asc" },
        { order: "asc" },
        { createdAt: "asc" },
      ],
    })
  }

  return jsonSuccess({ definitions })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasResourceActionForAuth(auth, "settings", "edit"))) {
    return forbidden("Missing permission: settings:edit")
  }

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0].message,parsed.error.flatten() as Record<string, unknown>)
  }

  const body = parsed.data
  const options = normalizeCustomFieldOptions(body.options)

  if (
    (body.type === CustomFieldType.single_select || body.type === CustomFieldType.multi_select) &&
    options.length === 0
  ) {
    return badRequest("Tanlov maydonlari uchun variantlar kerak")
  }

  if (
    !(body.type === CustomFieldType.single_select || body.type === CustomFieldType.multi_select) &&
    options.length > 0
  ) {
    return badRequest("Variantlar faqat tanlov maydonlariga kiritiladi")
  }

  const serviceType = await prisma.serviceType.findFirst({
    where: {
      id: body.serviceTypeId,
      workspaceId: auth.workspace.id,
    },
    select: {
      id: true,
      key: true,
    },
  })
  if (!serviceType) {
    return badRequest("Xizmat yo'nalishi topilmadi")
  }
  if (!isServiceTypeAllowedForEntity({ entityType: body.entityType, serviceTypeKey: serviceType.key })) {
    return badRequest("Tanlangan xizmat yo'nalishi bu bo'lim uchun mos emas")
  }

  try {
    const definition = await prisma.customFieldDefinition.create({
      data: {
        workspaceId: auth.workspace.id,
        serviceTypeId: serviceType.id,
        entityType: body.entityType,
        key: body.key,
        label: body.label,
        type: body.type,
        optionsJson:
          body.type === CustomFieldType.single_select || body.type === CustomFieldType.multi_select
            ? options
            : undefined,
        required: body.required ?? false,
        order: body.order ?? 0,
      },
      include: {
        serviceType: true,
      },
    })

    return jsonSuccess({ definition }, 201)
  } catch (err) {
    const prismaError = err as Error & { code?: string }
    if (prismaError.code === "P2002") {
      return conflict("Bu xizmat yo'nalishida shunday nomli maydon allaqachon bor")
    }
    throw err
  }
})
