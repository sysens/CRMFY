import { prisma } from "@/lib/server/db"
import { NoteFilters, NoteCreateInput, NoteUpdateMutationData } from "./note.types"

const authorSelect = {
  id: true,
  name: true,
  email: true,
  avatarUrl: true,
}

export async function findNotes(filters: NoteFilters) {
  const { workspaceId, contactId, dealId, leadId } = filters

  return prisma.note.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      ...(contactId && { contactId }),
      ...(dealId && { dealId }),
      ...(leadId && { leadId }),
    },
    include: { author: { select: authorSelect } },
    orderBy: { createdAt: "desc" },
  })
}

export async function findNoteById(id: string, workspaceId: string) {
  return prisma.note.findFirst({
    where: { id, workspaceId, deletedAt: null },
    include: { author: { select: authorSelect } },
  })
}

export async function createNote(data: NoteCreateInput) {
  return prisma.note.create({
    data: {
      workspaceId: data.workspaceId,
      authorId: data.authorId,
      body: data.body,
      contactId: data.contactId,
      dealId: data.dealId,
      leadId: data.leadId,
    },
    include: { author: { select: authorSelect } },
  })
}

export async function updateNote(id: string, workspaceId: string, data: NoteUpdateMutationData) {
  return prisma.note.update({
    where: { id, workspaceId },
    data,
    include: { author: { select: authorSelect } },
  })
}

export async function deleteNote(id: string, workspaceId: string) {
  return prisma.note.delete({
    where: { id, workspaceId },
  })
}
