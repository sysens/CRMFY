export {
  SESSION_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  setSessionCookie,
  setRefreshCookie,
  clearSessionCookie,
  clearRefreshCookie,
  clearAllAuthCookies,
  getSessionId,
  getRefreshToken,
  shouldUseSecureCookies,
} from "./cookies"

export {
  hashPassword,
  verifyPassword,
  getDummyPasswordHash,
  hashToken,
  generateToken,
  createResetToken,
  sessionExpiry,
  validatePasswordStrength,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
} from "./password"

export {
  getSession,
  getAuthBySessionId,
  createSession,
  createRefreshToken,
  revokeRefreshTokenValue,
  deleteSession,
  invalidateAllUserSessions,
  invalidateOtherUserSessions,
  getAuth,
  switchWorkspace,
  sanitizeAuth,
  getAuthSession,
  ROLE_RANK,
  type AuthContext,
  type GetAuthOptions,
} from "./session"

export {
  getServerSideAuth,
  clearAuthCache,
  type ServerAuthResult,
} from "./server-auth"

export {
  getAuthRepository,
  setAuthRepository,
  resetAuthRepository,
  type IAuthRepository,
  type UserWithMemberships,
  type MembershipWithWorkspace,
} from "./repository"
