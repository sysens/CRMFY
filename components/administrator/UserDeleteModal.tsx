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
            <strong>{state.user.name || state.user.email}</strong> barcha workspace&apos;lardan
            chiqariladi, sessiyalari bekor qilinadi va joriy paroli bilan kira olmaydi. Uning vazifalari,
            izohlari va workspace ma&apos;lumotlari saqlanib qoladi; workspace&apos;lar o&apos;chirilmaydi.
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
            {isDeleting ? "Bajarilmoqda..." : "Chiqarish va bloklash"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
