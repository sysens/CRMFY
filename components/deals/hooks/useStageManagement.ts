'use client'

import { useState, useCallback } from 'react'
import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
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
      await api.request(`/api/pipelines/${pipelineId}/stages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: newStageName.trim(), 
          color: '#475569',
          stageType: newStageType
        })
      })
      setNewStageName('')
      setNewStageType('normal')
      setIsStageModalOpen(false)
      await onSuccess()
    } catch (err) {
      Sentry.captureException(err, {
        tags: { component: 'DealsBoard', action: 'add-stage' },
        extra: { pipelineId, stageName: newStageName, stageType: newStageType },
      })
      toast.error(err instanceof ApiError ? err.message : ERROR_ADD_STAGE_DEFAULT)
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
      await api.request(`/api/stages/${stageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: stageNameInput.trim(),
          stageType: stageTypeInput
        })
      })
      setEditingStageId(null)
      await onSuccess()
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
            await api.request(`/api/stages/${stageId}`, {
              method: 'DELETE'
            })
            await onSuccess()
            toast.success(SUCCESS_STAGE_DELETED)
          } catch (err) {
            Sentry.captureException(err, {
              tags: { component: 'DealsBoard', action: 'delete-stage' },
              extra: { stageId, stageName },
            })
            toast.error(err instanceof ApiError ? err.message : ERROR_DELETE_STAGE_DEFAULT)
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
