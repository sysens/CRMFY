import { useConfirmDialog } from '@/components/ui/confirm-dialog'

/** Saqlanmagan o'zgarish bo'lsa, oynani yopishdan oldin so'raydi */
export function useAttemptClose(hasUnsavedChanges: boolean, onClose: () => void) {
  const { confirmAsync } = useConfirmDialog()

  return async () => {
    if (hasUnsavedChanges) {
      const confirmed = await confirmAsync({
        title: "Saqlanmagan o'zgarishlar",
        message: "Kiritilgan ma'lumotlar saqlanmagan. Modalni yopishni xohlaysizmi?",
        confirmLabel: 'Yopish',
        cancelLabel: 'Qolish',
        variant: 'destructive',
      })
      if (!confirmed) return
    }

    onClose()
  }
}
