"use client"

import { useState, useCallback, createContext, useContext, ReactNode } from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { t } from "@/lib/i18n"
import { Undo2, X, Trash2 } from "lucide-react"
import { cn } from "@/lib/utils"

interface ConfirmOptions {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: "default" | "destructive"
  onConfirm: () => void | Promise<void>
  onCancel?: () => void
}

type ConfirmAsyncOptions = Omit<ConfirmOptions, "onConfirm" | "onCancel">

interface UndoAction {
  id: string
  message: string
  onUndo: () => void | Promise<void>
  timeout: number
}

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => void
  showUndo: (message: string, onUndo: () => void | Promise<void>, timeout?: number) => string
  dismissUndo: (id: string) => void
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null)

export function useConfirm() {
  const context = useContext(ConfirmContext)
  if (!context) {
    throw new Error("useConfirm must be used within ConfirmProvider")
  }
  return context
}

export function useConfirmDialog() {
  const context = useConfirm()

  const confirmAsync = useCallback(
    (options: ConfirmAsyncOptions) =>
      new Promise<boolean>((resolve) => {
        context.confirm({
          ...options,
          onConfirm: () => resolve(true),
          onCancel: () => resolve(false),
        })
      }),
    [context]
  )

  return {
    ...context,
    confirmAsync,
  }
}

interface ConfirmProviderProps {
  children: ReactNode
}

export function ConfirmProvider({ children }: ConfirmProviderProps) {
  const [dialogState, setDialogState] = useState<ConfirmOptions | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [undoActions, setUndoActions] = useState<UndoAction[]>([])

  const confirm = useCallback((options: ConfirmOptions) => {
    setDialogState(options)
  }, [])

  const handleConfirm = async () => {
    if (!dialogState) return
    
    setIsLoading(true)
    try {
      await dialogState.onConfirm()
    } finally {
      setIsLoading(false)
      setDialogState(null)
    }
  }

  const handleCancel = () => {
    dialogState?.onCancel?.()
    setDialogState(null)
  }

  const showUndo = useCallback((message: string, onUndo: () => void | Promise<void>, timeout = 5000): string => {
    const id = Math.random().toString(36).substring(7)
    
    const action: UndoAction = { id, message, onUndo, timeout }
    setUndoActions(prev => [...prev, action])

    setTimeout(() => {
      setUndoActions(prev => prev.filter(a => a.id !== id))
    }, timeout)

    return id
  }, [])

  const dismissUndo = useCallback((id: string) => {
    setUndoActions(prev => prev.filter(a => a.id !== id))
  }, [])

  const handleUndo = async (action: UndoAction) => {
    dismissUndo(action.id)
    await action.onUndo()
  }

  return (
    <ConfirmContext.Provider value={{ confirm, showUndo, dismissUndo }}>
      {children}

      <AlertDialog open={!!dialogState} onOpenChange={(open) => !open && handleCancel()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {dialogState?.title || t("confirmations.deleteTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {dialogState?.message}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleCancel} disabled={isLoading}>
              {dialogState?.cancelLabel || t("common.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirm}
              disabled={isLoading}
              className={cn(
                dialogState?.variant === "destructive" && "bg-destructive text-destructive-foreground hover:bg-destructive/90"
              )}
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  {t("common.loading")}
                </span>
              ) : (
                dialogState?.confirmLabel || t("common.confirm")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {undoActions.map((action) => (
          <div
            key={action.id}
            className="flex items-center gap-3 bg-neutral-950 dark:bg-neutral-50 text-background px-4 py-3 rounded-lg shadow-lg animate-in slide-in-from-bottom-5"
          >
            <span className="text-sm">{action.message}</span>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-background hover:bg-neutral-50/20 dark:bg-neutral-950/20"
              onClick={() => handleUndo(action)}
            >
              <Undo2 className="h-4 w-4 mr-1" />
              {t("common.undo") || "Qaytarish"}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-background hover:bg-neutral-50/20 dark:bg-neutral-950/20"
              onClick={() => dismissUndo(action.id)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>
    </ConfirmContext.Provider>
  )
}

interface ConfirmDeleteButtonProps {
  onDelete: () => void | Promise<void>
  itemName?: string
  children?: ReactNode
  className?: string
  disabled?: boolean
  showUndo?: boolean
  undoMessage?: string
  onUndo?: () => void | Promise<void>
}

export function ConfirmDeleteButton({
  onDelete,
  itemName,
  children,
  className,
  disabled,
  showUndo: enableUndo,
  undoMessage,
  onUndo,
}: ConfirmDeleteButtonProps) {
  const { confirm, showUndo } = useConfirm()
  const [isDeleting, setIsDeleting] = useState(false)

  const handleClick = () => {
    confirm({
      title: t("confirmations.deleteTitle"),
      message: itemName 
        ? `"${itemName}" ${t("confirmations.deleteMessage").toLowerCase()}`
        : t("confirmations.deleteMessage"),
      confirmLabel: t("common.delete"),
      variant: "destructive",
      onConfirm: async () => {
        setIsDeleting(true)
        try {
          await onDelete()
          if (enableUndo && onUndo) {
            showUndo(undoMessage || t("success.deleted"), onUndo)
          }
        } finally {
          setIsDeleting(false)
        }
      },
    })
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("text-neutral-500 dark:text-neutral-400 hover:text-destructive", className)}
      onClick={handleClick}
      disabled={disabled || isDeleting}
    >
      {children || <Trash2 className="h-4 w-4" />}
    </Button>
  )
}

interface BulkActionsBarProps {
  selectedCount: number
  onDelete?: () => void | Promise<void>
  onClearSelection: () => void
  actions?: Array<{
    label: string
    icon?: ReactNode
    onClick: () => void | Promise<void>
    variant?: "default" | "destructive"
  }>
}

export function BulkActionsBar({
  selectedCount,
  onDelete,
  onClearSelection,
  actions = [],
}: BulkActionsBarProps) {
  const { confirm } = useConfirm()
  const [isLoading, setIsLoading] = useState(false)

  if (selectedCount === 0) return null

  const handleBulkDelete = () => {
    if (!onDelete) return

    confirm({
      title: t("confirmations.deleteTitle"),
      message: t("confirmations.deleteMultiple", { count: selectedCount }),
      confirmLabel: t("common.delete"),
      variant: "destructive",
      onConfirm: async () => {
        setIsLoading(true)
        try {
          await onDelete()
          onClearSelection()
        } finally {
          setIsLoading(false)
        }
      },
    })
  }

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 bg-orange-500 text-white px-4 py-2 rounded-lg shadow-lg animate-in slide-in-from-bottom-5">
      <span className="text-sm font-medium">
        {selectedCount} {t("common.selected")}
      </span>
      
      <div className="h-4 w-px bg-neutral-50 dark:bg-neutral-950/20" />

      {actions.map((action, index) => (
        <Button
          key={index}
          variant="ghost"
          size="sm"
          className={cn(
            "h-8 text-white hover:bg-neutral-50 dark:bg-neutral-950/20",
            action.variant === "destructive" && "hover:bg-destructive hover:text-destructive-foreground"
          )}
          onClick={async () => {
            setIsLoading(true)
            try {
              await action.onClick()
            } finally {
              setIsLoading(false)
            }
          }}
          disabled={isLoading}
        >
          {action.icon}
          {action.label}
        </Button>
      ))}

      {onDelete && (
        <Button
          variant="ghost"
          size="sm"
          className="h-8 text-white hover:bg-destructive hover:text-destructive-foreground"
          onClick={handleBulkDelete}
          disabled={isLoading}
        >
          <Trash2 className="h-4 w-4 mr-1" />
          {t("common.delete")}
        </Button>
      )}

      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-white hover:bg-neutral-50 dark:bg-neutral-950/20"
        onClick={onClearSelection}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  )
}
