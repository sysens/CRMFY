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
        'overflow-hidden rounded-md border border-neutral-800 bg-neutral-900 shadow-sm',
        className
      )}
    >
      {title || description ? (
        <div className="border-b border-neutral-800 bg-neutral-900 px-4 py-3">
          {title ? (
            <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-200">{title}</h3>
          ) : null}
          {description ? (
            <p className="mt-1 text-[11px] text-neutral-500">{description}</p>
          ) : null}
        </div>
      ) : null}
      <div className="divide-y divide-neutral-800">{children}</div>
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
        'group/field bg-neutral-900 px-4 py-3 transition-colors hover:bg-neutral-800',
        className
      )}
    >
      <div className="flex items-start gap-3">
        {icon ? (
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center text-neutral-500">
            {icon}
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          <label htmlFor={inputId} className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            {label}
          </label>

          {isEditing ? (
            <div className="mt-1.5 flex items-start gap-2">
              <div className="relative min-w-0 flex-1">
                {inputPrefix ? (
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-neutral-500">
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
                    className="min-h-24 resize-none rounded-md border-neutral-700 bg-neutral-950 text-sm font-semibold text-neutral-100 shadow-none"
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
                       'h-10 rounded-md border-neutral-700 bg-neutral-950 text-sm font-semibold text-neutral-100 shadow-none',
                      inputPrefix && 'pl-14'
                    )}
                  />
                )}
              </div>

              {canInlineEdit ? (
                <div className="flex shrink-0 gap-1">
                  <Button type="button" size="icon" className="h-9 w-9 rounded-md bg-neutral-100 text-neutral-950 hover:bg-white" onClick={() => void handleSave()}>
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="h-9 w-9 rounded-md border-neutral-700 bg-neutral-900 text-neutral-200 hover:bg-neutral-800"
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
              <div className="min-w-0 text-sm font-bold leading-tight text-neutral-100">
                {value}
              </div>
              {canInlineEdit ? (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 shrink-0 rounded-md text-neutral-500 opacity-0 transition-opacity hover:bg-neutral-800 hover:text-neutral-100 group-hover/field:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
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
