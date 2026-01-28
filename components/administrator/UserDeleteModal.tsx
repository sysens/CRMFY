'use client'

import { DeleteModalState } from './types'

interface UserDeleteModalProps {
  state: DeleteModalState
  isDeleting: boolean
  onClose: () => void
  onConfirm: () => Promise<void>
}

export function UserDeleteModal({ state, isDeleting, onClose, onConfirm }: UserDeleteModalProps) {
  if (!state.open || !state.user) return null

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex min-h-full items-center justify-center p-4">
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity" 
          onClick={() => !isDeleting && onClose()} 
        />
        <div className="relative bg-card rounded-2xl shadow-xl max-w-md w-full p-6 border border-border">
          <div className="flex items-center gap-4 mb-4">
            <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center flex-shrink-0">
              <svg className="w-6 h-6 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <div>
              <h3 className="text-lg font-semibold text-foreground">Foydalanuvchini o'chirish</h3>
              <p className="text-sm text-muted-foreground">Bu amalni ortga qaytarib bo'lmaydi</p>
            </div>
          </div>
          
          <div className="bg-muted/50 rounded-lg p-4 mb-6">
            <p className="text-sm text-muted-foreground">
              <strong className="text-foreground">{state.user.name || state.user.email}</strong> foydalanuvchisi va uning barcha ma'lumotlari o'chiriladi.
            </p>
          </div>

          <div className="flex gap-3 justify-end">
            <button
              onClick={onClose}
              disabled={isDeleting}
              className="px-4 py-2 text-sm font-medium text-foreground bg-background border border-input rounded-lg hover:bg-accent hover:text-accent-foreground transition-colors disabled:opacity-50"
            >
              Bekor qilish
            </button>
            <button
              onClick={onConfirm}
              disabled={isDeleting}
              className="px-4 py-2 text-sm font-medium text-white bg-destructive rounded-lg hover:bg-destructive/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isDeleting ? (
                <span className="flex items-center gap-2">
                  <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  O'chirilmoqda...
                </span>
              ) : 'O\'chirish'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
