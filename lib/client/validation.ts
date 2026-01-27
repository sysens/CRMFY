/**
 * Client-side validation utilities
 */

// Common disposable email providers
const DISPOSABLE_DOMAINS = [
  'tempmail.com', 'guerrillamail.com', '10minutemail.com',
  'mailinator.com', 'throwaway.email', 'temp-mail.org',
  'fakeinbox.com', 'trashmail.com', 'maildrop.cc',
  'getnada.com', 'tempr.email', 'sharklasers.com'
]

export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email)
}

export function validateEmailFormat(email: string): { valid: boolean; message?: string } {
  if (!email) {
    return { valid: false, message: 'Email kiritilishi shart' }
  }

  if (!isValidEmail(email)) {
    return { valid: false, message: 'Email formati noto\'g\'ri' }
  }

  const domain = email.split('@')[1]?.toLowerCase()
  
  if (domain) {
    // ✅ Check for disposable email providers
    if (DISPOSABLE_DOMAINS.includes(domain)) {
      return { 
        valid: false, 
        message: 'Vaqtinchalik email manzillaridan foydalanib bo\'lmaydi' 
      }
    }

    // Check for typos like gmial.com, yahooo.com
    const typos: Record<string, string> = {
      'gmial.com': 'gmail.com',
      'gmai.com': 'gmail.com',
      'yahooo.com': 'yahoo.com',
      'yaho.com': 'yahoo.com',
      'outlok.com': 'outlook.com',
      'hotmial.com': 'hotmail.com'
    }

    if (typos[domain]) {
      return { 
        valid: false, 
        message: `${typos[domain]} demoqchimisiz?` 
      }
    }
  }

  return { valid: true }
}

export function detectCapsLock(event: React.KeyboardEvent): boolean {
  return event.getModifierState && event.getModifierState('CapsLock')
}
