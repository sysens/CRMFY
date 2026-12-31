/**
 * Task Validation Utilities
 * 
 * Vazifa ma'lumotlarini validatsiya qilish uchun utility funksiyalar
 */

export interface TaskFormValidation {
  title?: string
  description?: string
  dueDate?: string
  dueTime?: string
  reminderDate?: string
  reminderTime?: string
}

/** Yil qisqa yozilsa (26), sana maydoni `0026-12-30` qaytaradi — bunday sana qabul qilinmaydi */
export const MIN_TASK_DATE = '2000-01-01'

/** Yaratish va tahrirlashda bir xil chegara; server ham shuni tekshiradi (task-input.ts) */
export function taskTitleLengthError(title: string): string | undefined {
  const { length } = title.trim()
  if (length < 3) return 'Vazifa nomi kamida 3 ta belgidan iborat bo\'lishi kerak'
  if (length > 200) return 'Vazifa nomi maksimal 200 ta belgidan iborat bo\'lishi mumkin'
  return undefined
}

export function taskDescriptionLengthError(description: string): string | undefined {
  return description.trim().length > 1000 ? 'Tavsif maksimal 1000 ta belgidan iborat bo\'lishi mumkin' : undefined
}

export function validateTaskForm(form: {
  title: string
  description: string
  dueDate: string
  dueTime: string
  reminderDate: string
  reminderTime: string
}): TaskFormValidation {
  const errors: TaskFormValidation = {}

  // Title validation
  if (!form.title || form.title.trim().length === 0) {
    errors.title = 'Vazifa nomi majburiy'
  } else {
    const titleError = taskTitleLengthError(form.title)
    if (titleError) errors.title = titleError
  }

  // Description validation
  const descriptionError = taskDescriptionLengthError(form.description)
  if (descriptionError) errors.description = descriptionError

  // Due date validation
  if (!form.dueDate) {
    errors.dueDate = 'Muddat majburiy'
  } else {
    const dueDate = new Date(form.dueDate)
    if (isNaN(dueDate.getTime()) || form.dueDate < MIN_TASK_DATE) {
      errors.dueDate = 'Noto\'g\'ri sana formati'
    }
  }

  // Due time validation
  if (!form.dueTime) {
    errors.dueTime = 'Muddat vaqtini kiriting'
  } else {
    const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/
    if (!timeRegex.test(form.dueTime)) {
      errors.dueTime = 'Noto\'g\'ri vaqt formati (HH:MM)'
    }
  }

  // Reminder validation
  if (form.reminderDate && !form.reminderTime) {
    errors.reminderTime = 'Eslatma sanasi kiritilgan bo\'lsa, vaqt ham kiritilishi kerak'
  }
  if (!form.reminderDate && form.reminderTime) {
    errors.reminderDate = 'Eslatma vaqti kiritilgan bo\'lsa, sana ham kiritilishi kerak'
  }

  if (form.reminderDate && form.reminderTime) {
    const reminderDateTime = new Date(`${form.reminderDate}T${form.reminderTime}`)
    const dueDateTime = new Date(`${form.dueDate}T${form.dueTime || '09:00'}`)
    
    if (isNaN(reminderDateTime.getTime()) || form.reminderDate < MIN_TASK_DATE) {
      errors.reminderDate = 'Noto\'g\'ri eslatma sanasi'
    } else if (reminderDateTime >= dueDateTime) {
      errors.reminderDate = 'Eslatma vaqti vazifa muddatidan oldin bo\'lishi kerak'
    } else if (reminderDateTime < new Date()) {
      errors.reminderTime = 'Eslatma vaqti o\'tib ketgan'
    }
  }

  return errors
}

export function hasValidationErrors(errors: TaskFormValidation): boolean {
  return Object.keys(errors).length > 0
}

export function getFirstError(errors: TaskFormValidation): string | null {
  const keys = Object.keys(errors) as (keyof TaskFormValidation)[]
  return keys.length > 0 ? errors[keys[0]] || null : null
}
