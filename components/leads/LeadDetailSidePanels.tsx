'use client'

import { ListTodo, MessageSquare, Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { MemberPicker } from '@/components/ui/MemberPicker'
import { Textarea } from '@/components/ui/textarea'

interface MemberReference {
  id: string
  name: string | null
}

interface LeadDetailSidePanelNote {
  id: string
  body: string
  createdAt: string
  author?: { name: string | null }
}

interface LeadDetailSidePanelsProps {
  mentionMember: MemberReference | null
  newNote: string
  notes: LeadDetailSidePanelNote[]
  onAddNote: () => Promise<void>
  onMentionMemberChange: (member: MemberReference | null) => void
  onNewNoteChange: (value: string) => void
}

export function LeadDetailSidePanels({
  mentionMember,
  newNote,
  notes,
  onAddNote,
  onMentionMemberChange,
  onNewNoteChange,
}: LeadDetailSidePanelsProps) {
  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 xl:grid-cols-2">
      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 text-neutral-100 shadow-2xl">
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-4 py-3">
          <MessageSquare className="h-4 w-4 text-neutral-500" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-200">Eslatmalar</h3>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {notes.length > 0 ? (
            notes.map((note) => (
              <div key={note.id} className="rounded-md border border-neutral-800 bg-neutral-950 p-3 text-sm">
                <p className="whitespace-pre-wrap break-words text-neutral-100">{note.body}</p>
                <div className="mt-2 flex items-center justify-between gap-3 text-[10px] italic text-neutral-500">
                  <span className="truncate">{note.author?.name || 'Tizim'}</span>
                  <span className="shrink-0">{new Date(note.createdAt).toLocaleString()}</span>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-md border border-dashed border-neutral-800 bg-neutral-950/50 px-4 py-6 text-sm text-neutral-500">
              Hozircha eslatma yo'q.
            </div>
          )}
        </div>

        <div className="shrink-0 space-y-3 border-t border-neutral-800 px-4 py-3">
          <MemberPicker
            value={mentionMember}
            onChange={onMentionMemberChange}
            placeholder="@ xodimni belgilang"
            purpose="mentions"
          />
          <div className="flex gap-2">
            <Textarea
              placeholder="Yangi eslatma yozing... Mention uchun @email yoki @[Ism](userId)"
              className="min-h-[84px] resize-none rounded-md border-neutral-700 bg-neutral-950 text-sm text-neutral-100"
              value={newNote}
              onChange={(event) => onNewNoteChange(event.target.value)}
            />
            <Button
              type="button"
              aria-label="Eslatma qo'shish"
              className="h-auto shrink-0 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white"
              disabled={!newNote.trim()}
              onClick={() => void onAddNote()}
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </section>

      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 text-neutral-100 shadow-2xl">
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-4 py-3">
          <ListTodo className="h-4 w-4 text-neutral-500" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-200">Vazifalar</h3>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="rounded-md border border-neutral-800 bg-neutral-950 p-4 text-sm text-neutral-500">
            Bu lidga bog'langan vazifalar shu yerda ko'rsatiladi. Vazifa qo'shish uchun Vazifalar modulidagi yangi
            kanbandan foydalaniladi.
          </div>
        </div>
      </section>
    </div>
  )
}
