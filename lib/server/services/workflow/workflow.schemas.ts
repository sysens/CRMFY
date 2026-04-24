import { z } from "zod"

import type { JsonObject, JsonValue } from "@/lib/shared/json"
import { WORKFLOW_NODE_TYPES, WORKFLOW_TRIGGER_TYPES } from "./workflow.types"

type WorkflowJsonValue = JsonValue

export const workflowJsonValueSchema: z.ZodType<WorkflowJsonValue> = z.lazy(() =>
  z.union([
    z.string().max(4000),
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

export const workflowCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  trigger: z.object({
    type: z.enum(WORKFLOW_TRIGGER_TYPES),
    config: workflowJsonObjectSchema.optional(),
  }),
  nodes: z.array(workflowNodeSchema).max(100).optional(),
  isActive: z.boolean().default(true),
})

export const workflowUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  trigger: z
    .object({
      type: z.enum(WORKFLOW_TRIGGER_TYPES),
      config: workflowJsonObjectSchema.optional(),
    })
    .optional(),
  nodes: z.array(workflowNodeSchema).max(100).optional(),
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
