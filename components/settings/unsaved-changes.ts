import { useEffect } from 'react'

let dirtyForms = 0

export const hasUnsavedChanges = () => dirtyForms > 0

/** Forma saqlanmagan bo'lsa SettingsPage buni bilib, boshqa bo'limga o'tishdan oldin so'raydi */
export function useUnsavedChanges(isDirty: boolean) {
  useEffect(() => {
    if (!isDirty) return
    dirtyForms += 1
    return () => {
      dirtyForms -= 1
    }
  }, [isDirty])
}
