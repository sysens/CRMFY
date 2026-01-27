/**
 * Password strength checker utility
 */

export type PasswordStrength = 'weak' | 'medium' | 'strong' | 'very-strong'

export interface PasswordStrengthResult {
  strength: PasswordStrength
  score: number // 0-100
  feedback: string[]
  color: string
}

/**
 * Check for sequential characters (123, abc, etc.)
 */
function hasSequentialChars(password: string): boolean {
  for (let i = 0; i < password.length - 2; i++) {
    const char1 = password.charCodeAt(i)
    const char2 = password.charCodeAt(i + 1)
    const char3 = password.charCodeAt(i + 2)
    
    // Check ascending sequence (123, abc)
    if (char2 === char1 + 1 && char3 === char2 + 1) {
      return true
    }
    
    // Check descending sequence (321, cba)
    if (char2 === char1 - 1 && char3 === char2 - 1) {
      return true
    }
  }
  return false
}

/**
 * Calculate password entropy (randomness)
 */
function calculateEntropy(password: string): number {
  const charSet = new Set(password)
  const poolSize = charSet.size
  const length = password.length
  
  if (poolSize === 0 || length === 0) return 0
  
  // Entropy = log2(poolSize^length)
  return Math.log2(Math.pow(poolSize, length))
}

export function checkPasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return {
      strength: 'weak',
      score: 0,
      feedback: ['Parol kiritilishi shart'],
      color: 'text-gray-400'
    }
  }

  let score = 0
  const feedback: string[] = []

  // Length check
  if (password.length >= 8) {
    score += 25
  } else {
    feedback.push('Kamida 8 ta belgi bo\'lishi kerak')
  }

  if (password.length >= 12) {
    score += 10
  }

  // Uppercase check
  if (/[A-Z]/.test(password)) {
    score += 20
  } else {
    feedback.push('Katta harf qo\'shing')
  }

  // Lowercase check
  if (/[a-z]/.test(password)) {
    score += 20
  } else {
    feedback.push('Kichik harf qo\'shing')
  }

  // Number check
  if (/\d/.test(password)) {
    score += 15
  } else {
    feedback.push('Raqam qo\'shing')
  }

  // Special character check
  if (/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
    score += 15
  } else {
    feedback.push('Maxsus belgi qo\'shing (!@#$...)')
  }

  // No common patterns
  const commonPatterns = ['123', 'abc', 'qwerty', 'password', 'admin']
  const lowerPassword = password.toLowerCase()
  if (commonPatterns.some(pattern => lowerPassword.includes(pattern))) {
    score -= 20
    feedback.push('Oddiy parollardan foydalanmang')
  }

  // ✅ Check for sequential characters
  if (hasSequentialChars(password)) {
    score -= 15
    feedback.push('Ketma-ket belgilardan foydalanmang')
  }

  // ✅ Check entropy (randomness)
  const entropy = calculateEntropy(password)
  if (entropy < 40 && password.length >= 8) {
    score -= 10
    feedback.push('Parol juda oddiy (takrorlanuvchi belgilar)')
  }

  // Determine strength
  let strength: PasswordStrength
  let color: string

  if (score >= 80) {
    strength = 'very-strong'
    color = 'text-green-600 dark:text-green-400'
  } else if (score >= 60) {
    strength = 'strong'
    color = 'text-blue-600 dark:text-blue-400'
  } else if (score >= 40) {
    strength = 'medium'
    color = 'text-yellow-600 dark:text-yellow-400'
  } else {
    strength = 'weak'
    color = 'text-red-600 dark:text-red-400'
  }

  return {
    strength,
    score: Math.max(0, Math.min(100, score)),
    feedback: feedback.length > 0 ? feedback : ['Yaxshi parol!'],
    color
  }
}

export function getStrengthLabel(strength: PasswordStrength): string {
  const labels: Record<PasswordStrength, string> = {
    'weak': 'Zaif',
    'medium': 'O\'rtacha',
    'strong': 'Kuchli',
    'very-strong': 'Juda kuchli'
  }
  return labels[strength]
}
