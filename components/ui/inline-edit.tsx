'use client'

import { Check, Edit3, X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

type InlineEditInputType = 'text' | 'number' | 'textarea'

interface InlineEditPanelProps {
  children: ReactNode
  className?: string
  description?: string
  title?: string
}

interface InlineEditFieldProps {
  className?: string
  disabled?: boolean
  editing?: boolean
  icon?: ReactNode
  inputPrefix?: ReactNode
  inputType?: InlineEditInputType
  inputValue?: string
  label: string
  min?: string
  onInputChange?: (value: string) => void
  onSave?: (value: string) => void | Promise<void>
  placeholder?: string
  readOnly?: boolean
  step?: string
  value: ReactNode
}

export interface EventData {
  event: string
  date: string
  start: string
  end: string
  location: string
  url: string
  desc: string
}

interface InlineEditCardProps {
  data: EventData
  onDataChange: (data: EventData) => void
  title?: string
}

export function InlineEditPanel({
  children,
  className,
  description,
  title,
}: InlineEditPanelProps) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-2xl border border-neutral-200/70 bg-neutral-50/75 shadow-sm backdrop-blur-xl dark:border-neutral-800/80 dark:bg-neutral-950/80',
        className
      )}
    >
      {title || description ? (
        <div className="border-b border-neutral-200/70 bg-neutral-100/60 px-5 py-4 dark:border-neutral-800/80 dark:bg-neutral-900/60">
          {title ? (
            <h3 className="text-sm font-bold text-neutral-950 dark:text-neutral-50">{title}</h3>
          ) : null}
          {description ? (
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{description}</p>
          ) : null}
        </div>
      ) : null}
      <div className="divide-y divide-neutral-200/70 dark:divide-neutral-800/80">{children}</div>
    </section>
  )
}

export function InlineEditField({
  className,
  disabled = false,
  editing = false,
  icon,
  inputPrefix,
  inputType = 'text',
  inputValue,
  label,
  min,
  onInputChange,
  onSave,
  placeholder,
  readOnly = false,
  step,
  value,
}: InlineEditFieldProps) {
  const inputId = useId()
  const [localEditing, setLocalEditing] = useState(false)
  const [localValue, setLocalValue] = useState(inputValue ?? '')
  const isControlled = typeof inputValue === 'string' && Boolean(onInputChange)
  const isEditing = editing || localEditing
  const currentInputValue = isControlled ? inputValue ?? '' : localValue
  const canInlineEdit = Boolean(onSave) && !readOnly

  const handleChange = (nextValue: string) => {
    if (isControlled) {
      onInputChange?.(nextValue)
      return
    }
    setLocalValue(nextValue)
  }

  const handleSave = async () => {
    if (!onSave) return
    await onSave(currentInputValue)
    setLocalEditing(false)
  }

  return (
    <div
      className={cn(
        'group/field bg-neutral-50/80 px-5 py-4 transition-colors hover:bg-neutral-100/80 dark:bg-neutral-950/75 dark:hover:bg-neutral-900/80',
        className
      )}
    >
      <div className="flex items-start gap-3">
        {icon ? (
          <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center text-neutral-500 dark:text-neutral-400">
            {icon}
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          <label htmlFor={inputId} className="block text-xs font-medium text-neutral-500 dark:text-neutral-400">
            {label}
          </label>

          {isEditing ? (
            <div className="mt-1.5 flex items-start gap-2">
              <div className="relative min-w-0 flex-1">
                {inputPrefix ? (
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    {inputPrefix}
                  </span>
                ) : null}
                {inputType === 'textarea' ? (
                  <Textarea
                    id={inputId}
                    value={currentInputValue}
                    onChange={(event) => handleChange(event.target.value)}
                    placeholder={placeholder}
                    disabled={disabled}
                    className="min-h-24 resize-none rounded-xl border-neutral-200/70 bg-neutral-50/85 text-sm font-semibold text-neutral-950 shadow-none dark:border-neutral-800 dark:bg-neutral-950/90 dark:text-neutral-50"
                  />
                ) : (
                  <Input
                    id={inputId}
                    type={inputType}
                    min={min}
                    step={step}
                    value={currentInputValue}
                    onChange={(event) => handleChange(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && canInlineEdit) void handleSave()
                    }}
                    placeholder={placeholder}
                    disabled={disabled}
                    className={cn(
                      'h-10 rounded-xl border-neutral-200/70 bg-neutral-50/85 text-sm font-semibold text-neutral-950 shadow-none dark:border-neutral-800 dark:bg-neutral-950/90 dark:text-neutral-50',
                      inputPrefix && 'pl-14'
                    )}
                  />
                )}
              </div>

              {canInlineEdit ? (
                <div className="flex shrink-0 gap-1">
                  <Button type="button" size="icon" className="h-9 w-9 rounded-xl" onClick={() => void handleSave()}>
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="h-9 w-9 rounded-xl"
                    onClick={() => {
                      setLocalValue(inputValue ?? '')
                      setLocalEditing(false)
                    }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-1 flex min-h-7 items-center justify-between gap-3">
              <div className="min-w-0 text-base font-bold leading-tight text-neutral-950 dark:text-neutral-50">
                {value}
              </div>
              {canInlineEdit ? (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 shrink-0 rounded-xl opacity-0 transition-opacity group-hover/field:opacity-100"
                  onClick={() => {
                    setLocalValue(inputValue ?? '')
                    setLocalEditing(true)
                  }}
                >
                  <Edit3 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function InlineEditCard({
  data,
  onDataChange,
  title = 'Update Details',
}: InlineEditCardProps) {
  return (
    <InlineEditPanel title={title} className="mx-auto w-full max-w-md">
      <InlineEditField
        label="Event"
        value={data.event}
        inputValue={data.event}
        onSave={(event) => onDataChange({ ...data, event })}
      />
      <InlineEditField
        label="Date"
        value={data.date}
        inputValue={data.date}
        onSave={(date) => onDataChange({ ...data, date })}
      />
      <InlineEditField
        label="URL"
        value={data.url}
        inputValue={data.url}
        onSave={(url) => onDataChange({ ...data, url })}
      />
      <InlineEditField
        label="Description"
        inputType="textarea"
        value={data.desc}
        inputValue={data.desc}
        onSave={(desc) => onDataChange({ ...data, desc })}
      />
    </InlineEditPanel>
  )
}
