import { z } from "zod"

import type { JsonObject, JsonValue } from "@/lib/shared/json"
import { WORKFLOW_NODE_TYPES, WORKFLOW_TRIGGER_TYPES } from "./workflow.types"

type WorkflowJsonValue = JsonValue

export const workflowJsonValueSchema: z.ZodType<WorkflowJsonValue> = z.lazy(() =>
  z.union([
    z.string().max(4000, "Matn 4000 belgidan oshmasligi kerak"),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(workflowJsonValueSchema).max(100),
    z.record(z.string().max(120), workflowJsonValueSchema).refine(
      (value) => Object.keys(value).length <= 120,
      "Too many object keys"
    ),
  ])
)

export const workflowJsonObjectSchema: z.ZodType<JsonObject> = z
  .record(z.string().max(120), workflowJsonValueSchema)
  .refine((value) => Object.keys(value).length <= 120, "Too many object keys")

export const workflowNodeSchema = z.object({
  id: z.string().trim().min(1).max(120),
  type: z.enum(WORKFLOW_NODE_TYPES),
  config: workflowJsonObjectSchema,
  position: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
  }),
  nextNodes: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
})

const workflowNameSchema = z
  .string()
  .trim()
  .min(1, "Workflow nomi kiritilishi kerak")
  .max(120, "Workflow nomi 120 belgidan oshmasligi kerak")
const workflowDescriptionSchema = z
  .string()
  .trim()
  .max(1000, "Tavsif 1000 belgidan oshmasligi kerak")
  .optional()
  .nullable()
const workflowNodesSchema = z
  .array(workflowNodeSchema)
  .max(100, "Workflow'da ko'pi bilan 100 ta qadam bo'lishi mumkin")
  .optional()

export const workflowCreateSchema = z.object({
  name: workflowNameSchema,
  description: workflowDescriptionSchema,
  trigger: z.object({
    type: z.enum(WORKFLOW_TRIGGER_TYPES),
    config: workflowJsonObjectSchema.optional(),
  }),
  nodes: workflowNodesSchema,
  isActive: z.boolean().default(true),
})

export const workflowUpdateSchema = z.object({
  name: workflowNameSchema.optional(),
  description: workflowDescriptionSchema,
  trigger: z
    .object({
      type: z.enum(WORKFLOW_TRIGGER_TYPES),
      config: workflowJsonObjectSchema.optional(),
    })
    .optional(),
  nodes: workflowNodesSchema,
  isActive: z.boolean().optional(),
})

export const workflowDecisionSchema = z.object({
  approvalId: z.string().trim().min(1),
  note: z.string().trim().max(1000).optional().nullable(),
})

export const workflowFormSubmissionSchema = z.object({
  formRequestId: z.string().trim().min(1),
  submission: workflowJsonObjectSchema,
})
