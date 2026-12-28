import "dotenv/config"

import { prisma } from "../lib/server/db"
import {
  drainUnassignedLeads,
  isEligibleLeadDistributionOwner,
  requeueLeadForDistribution,
} from "../lib/server/services/lead-distribution.service"

interface CliOptions {
  workspaceId: string | null
  apply: boolean
  redistribute: boolean
  limit: number
}

interface InvalidLeadPreview {
  id: string
  title: string | null
  status: string
  ownerId: string | null
  createdAt: Date
}

function parseOptions(argv: string[]): CliOptions {
  const options: CliOptions = {
    workspaceId: null,
    apply: false,
    redistribute: false,
    limit: 100,
  }

  for (const arg of argv) {
    if (arg === "--apply") {
      options.apply = true
      continue
    }

    if (arg === "--redistribute") {
      options.redistribute = true
      continue
    }

    if (arg.startsWith("--workspace-id=")) {
      options.workspaceId = arg.slice("--workspace-id=".length).trim() || null
      continue
    }

    if (arg.startsWith("--limit=")) {
      const parsed = Number.parseInt(arg.slice("--limit=".length), 10)
      if (Number.isFinite(parsed) && parsed > 0) {
        options.limit = Math.min(parsed, 1_000)
      }
    }
  }

  return options
}

async function listTargetWorkspaces(workspaceId: string | null): Promise<string[]> {
  if (workspaceId) {
    const workspace = await prisma.workspace.findFirst({
      where: {
        id: workspaceId,
        inboxRoutingMode: "centralized",
      },
      select: { id: true },
    })
    return workspace ? [workspace.id] : []
  }

  const workspaces = await prisma.workspace.findMany({
    where: {
      inboxRoutingMode: "centralized",
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  })

  return workspaces.map((workspace) => workspace.id)
}

async function findInvalidOwnerLeads(workspaceId: string, limit: number): Promise<InvalidLeadPreview[]> {
  const leads = await prisma.lead.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      ownerId: { not: null },
      status: { in: ["UNASSIGNED", "NEW", "CONTACTED", "QUALIFIED", "PROPOSAL"] },
    },
    select: {
      id: true,
      title: true,
      status: true,
      ownerId: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit,
  })

  const invalidLeads: InvalidLeadPreview[] = []
  for (const lead of leads) {
    const isEligible = await isEligibleLeadDistributionOwner({
      workspaceId,
      userId: lead.ownerId,
    })
    if (!isEligible) {
      invalidLeads.push(lead)
    }
  }

  return invalidLeads
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2))
  const workspaceIds = await listTargetWorkspaces(options.workspaceId)

  if (workspaceIds.length === 0) {
    console.log("Centralized workspace topilmadi.")
    return
  }

  let totalInvalid = 0
  let totalRequeued = 0
  let totalAssigned = 0

  for (const workspaceId of workspaceIds) {
    const invalidLeads = await findInvalidOwnerLeads(workspaceId, options.limit)
    totalInvalid += invalidLeads.length

    console.log(`Workspace ${workspaceId}: invalid owner leadlar ${invalidLeads.length}`)
    for (const lead of invalidLeads.slice(0, 20)) {
      console.log(`- ${lead.id} | ${lead.status} | owner=${lead.ownerId ?? "-"} | ${lead.title ?? "-"}`)
    }

    if (!options.apply) {
      continue
    }

    for (const lead of invalidLeads) {
      await requeueLeadForDistribution({
        workspaceId,
        leadId: lead.id,
        reason: "manual_repair",
      })
      totalRequeued += 1
    }

    if (options.redistribute) {
      const result = await drainUnassignedLeads({
        workspaceId,
        limit: Math.max(options.limit, invalidLeads.length),
        source: "manual_repair",
      })
      totalAssigned += result.assigned
    }
  }

  console.log(`Jami invalid: ${totalInvalid}`)
  console.log(`Requeue qilingan: ${totalRequeued}`)
  console.log(`Qayta taqsimlangan: ${totalAssigned}`)
  if (!options.apply) {
    console.log("Dry-run. O'zgartirish uchun --apply, online operatorlarga taqsimlash uchun --redistribute qo'shing.")
  }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
