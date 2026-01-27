'use client'

import { useState, useCallback } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import {
  ERROR_ADD_STAGE_DEFAULT,
  ERROR_DELETE_STAGE_DEFAULT,
  CONFIRM_DELETE_STAGE_TEXT,
  LABEL_DELETE_ACTION,
  LABEL_CANCEL_ACTION,
  SUCCESS_STAGE_DELETED,
} from '../constants'

interface UseStageManagementReturn {
  editingStageId: string | null
  stageNameInput: string
  stageTypeInput: 'normal' | 'won' | 'lost'
  isAddingStage: boolean
  isStageModalOpen: boolean
  newStageName: string
  newStageType: 'normal' | 'won' | 'lost'
  setEditingStageId: (id: string | null) => void
  setStageNameInput: (name: string) => void
  setStageTypeInput: (type: 'normal' | 'won' | 'lost') => void
  setIsStageModalOpen: (open: boolean) => void
  setNewStageName: (name: string) => void
  setNewStageType: (type: 'normal' | 'won' | 'lost') => void
  handleAddStage: (pipelineId: string) => Promise<void>
  handleRenameStage: (stageId: string) => Promise<void>
  handleDeleteStage: (stageId: string, stageName: string) => Promise<void>
}

export function useStageManagement(onSuccess: () => Promise<void>): UseStageManagementReturn {
  const [editingStageId, setEditingStageId] = useState<string | null>(null)
  const [stageNameInput, setStageNameInput] = useState('')
  const [stageTypeInput, setStageTypeInput] = useState<'normal' | 'won' | 'lost'>('normal')
  const [isAddingStage, setIsAddingStage] = useState(false)
  const [isStageModalOpen, setIsStageModalOpen] = useState(false)
  const [newStageName, setNewStageName] = useState('')
  const [newStageType, setNewStageType] = useState<'normal' | 'won' | 'lost'>('normal')

  const handleAddStage = useCallback(async (pipelineId: string) => {
    if (!pipelineId || !newStageName.trim()) return
    
    setIsAddingStage(true)
    try {
      const res = await fetch(`/api/pipelines/${pipelineId}/stages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: newStageName.trim(), 
          color: '#475569',
          stageType: newStageType
        })
      })
      if (res.ok) {
        setNewStageName('')
        setNewStageType('normal')
        setIsStageModalOpen(false)
        await onSuccess()
      } else {
        let errorMsg = ERROR_ADD_STAGE_DEFAULT
        try {
          const contentType = res.headers.get('content-type')
          if (contentType && contentType.includes('application/json')) {
            const errData = await res.json()
            errorMsg = errData.error || errorMsg
          }
        } catch (e) {
          Sentry.captureException(e, {
            tags: { component: 'DealsBoard', action: 'parse-error-response' },
            extra: { originalAction: 'add-stage' },
          })
        }
        toast.error(errorMsg)
      }
    } catch (err) {
      Sentry.captureException(err, {
        tags: { component: 'DealsBoard', action: 'add-stage' },
        extra: { pipelineId, stageName: newStageName, stageType: newStageType },
      })
    } finally {
      setIsAddingStage(false)
    }
  }, [newStageName, newStageType, onSuccess])

  const handleRenameStage = useCallback(async (stageId: string) => {
    if (!stageNameInput.trim()) {
      setEditingStageId(null)
      return
    }
    try {
      const res = await fetch(`/api/stages/${stageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: stageNameInput.trim(),
          stageType: stageTypeInput
        })
      })
      if (res.ok) {
        setEditingStageId(null)
        await onSuccess()
      }
    } catch (err) {
      Sentry.captureException(err, {
        tags: { component: 'DealsBoard', action: 'rename-stage' },
        extra: { stageId, stageName: stageNameInput, stageType: stageTypeInput },
      })
    }
  }, [stageNameInput, stageTypeInput, onSuccess])

  const handleDeleteStage = useCallback(async (stageId: string, stageName: string) => {
    // Use toast with confirmation instead of window.confirm
    toast.warning(CONFIRM_DELETE_STAGE_TEXT(stageName), {
      action: {
        label: LABEL_DELETE_ACTION,
        onClick: async () => {
          try {
            const res = await fetch(`/api/stages/${stageId}`, {
              method: 'DELETE'
            })
            if (res.ok) {
              await onSuccess()
              toast.success(SUCCESS_STAGE_DELETED)
            } else {
              const data = await res.json()
              toast.error(data.error || ERROR_DELETE_STAGE_DEFAULT)
            }
          } catch (err) {
            Sentry.captureException(err, {
              tags: { component: 'DealsBoard', action: 'delete-stage' },
              extra: { stageId, stageName },
            })
            toast.error(ERROR_DELETE_STAGE_DEFAULT)
          }
        }
      },
      cancel: {
        label: LABEL_CANCEL_ACTION,
        onClick: () => {}
      }
    })
  }, [onSuccess])

  return {
    editingStageId,
    stageNameInput,
    stageTypeInput,
    isAddingStage,
    isStageModalOpen,
    newStageName,
    newStageType,
    setEditingStageId,
    setStageNameInput,
    setStageTypeInput,
    setIsStageModalOpen,
    setNewStageName,
    setNewStageType,
    handleAddStage,
    handleRenameStage,
    handleDeleteStage,
  }
}
