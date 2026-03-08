'use client'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DeleteModalState } from './types'

interface UserDeleteModalProps {
  state: DeleteModalState
  isDeleting: boolean
  onClose: () => void
  onConfirm: () => Promise<void>
}

export function UserDeleteModal({ state, isDeleting, onClose, onConfirm }: UserDeleteModalProps) {
  if (!state.user) return null

  return (
    <AlertDialog open={state.open} onOpenChange={(open) => !open && !isDeleting && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Foydalanuvchini o&apos;chirish</AlertDialogTitle>
          <AlertDialogDescription>
            <strong>{state.user.name || state.user.email}</strong> foydalanuvchisi va uning barcha
            ma&apos;lumotlari o&apos;chiriladi. Bu amalni ortga qaytarib bo&apos;lmaydi.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Bekor qilish</AlertDialogCancel>
          <AlertDialogAction
            disabled={isDeleting}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={(event) => {
              event.preventDefault()
              void onConfirm()
            }}
          >
            {isDeleting ? "O'chirilmoqda..." : "O'chirish"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
