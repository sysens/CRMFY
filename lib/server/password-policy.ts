export function validatePassword(password: string): { valid: boolean; error?: string } {
  if (password.length < 8) {
    return { valid: false, error: "Parol kamida 8 ta belgidan iborat bo'lishi kerak" };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, error: "Parolda kamida bitta katta harf bo'lishi kerak" };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, error: "Parolda kamida bitta kichik harf bo'lishi kerak" };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, error: "Parolda kamida bitta raqam bo'lishi kerak" };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, error: "Parolda kamida bitta maxsus belgi bo'lishi kerak" };
  }
  return { valid: true };
}

//re_eorgiE9q_FaL8FD7CmDSrGTT3EfbMMEce