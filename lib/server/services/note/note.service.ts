import { TimelineEntityType } from "@/lib/shared/prisma-enums"
import * as repo from "./note.repository"
import {
  NoteFilters,
  NoteCreateInput,
  NoteUpdateInput,
  NoteUpdateMutationData,
} from "./note.types"
import { AuditAction, createAuditLog } from "@/lib/server/audit-logger"
import { recordTimelineEvent } from "@/lib/server/events"
import { logger } from "@/lib/server/logger"

export class NoteService {
  async list(filters: NoteFilters) {
    return repo.findNotes(filters)
  }

  async getById(id: string, workspaceId: string) {
    return repo.findNoteById(id, workspaceId)
  }

  async create(data: NoteCreateInput) {
    const note = await repo.createNote(data)

    if (data.contactId) {
      await recordTimelineEvent({
        workspaceId: data.workspaceId,
        entityType: TimelineEntityType.contact,
        entityId: data.contactId,
        type: "contact.note_created",
        payload: { noteId: note.id, body: note.body },
      })
    }

    if (data.dealId) {
      await recordTimelineEvent({
        workspaceId: data.workspaceId,
        entityType: TimelineEntityType.deal,
        entityId: data.dealId,
        type: "deal.note_created",
        payload: { noteId: note.id, body: note.body },
      })
    }

    await createAuditLog({
      action: AuditAction.CREATE,
      entityType: "note",
      entityId: note.id,
      payload: { contactId: data.contactId, dealId: data.dealId, leadId: data.leadId },
      userId: data.authorId,
      workspaceId: data.workspaceId,
    })

    logger.info({
      type: "business_event",
      event: "note_created",
      noteId: note.id,
      workspaceId: data.workspaceId,
    })

    return note
  }

  async update(id: string, workspaceId: string, data: NoteUpdateInput) {
    const updateData: NoteUpdateMutationData = {}
    if (data.body !== undefined) updateData.body = data.body

    const note = await repo.updateNote(id, workspaceId, updateData)

    logger.info({
      type: "business_event",
      event: "note_updated",
      noteId: id,
      workspaceId,
    })

    return note
  }

  async delete(id: string, workspaceId: string) {
    await repo.deleteNote(id, workspaceId)

    logger.info({
      type: "business_event",
      event: "note_deleted",
      noteId: id,
      workspaceId,
    })
  }
}

export const noteService = new NoteService()
