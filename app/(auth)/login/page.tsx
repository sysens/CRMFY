import { LoginForm } from './components/LoginForm'
import { sanitizeReturnUrl } from './utils/return-url'

interface LoginPageProps {
  searchParams?: Promise<{
    returnUrl?: string | string[]
    reset?: string | string[]
    verified?: string | string[]
    error?: string | string[]
    expired?: string | string[]
  }>
}

function resolveSingleSearchParam(value?: string | string[]): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = searchParams ? await searchParams : undefined
  // `?verified=success` va `?error=...` faqat /api/auth/verify-email dan keladi. Xom `error` matni ko'rsatilmaydi.
  const emailVerification =
    resolveSingleSearchParam(params?.verified) === 'success' ? 'success' : params?.error ? 'error' : undefined

  return (
    <LoginForm
      initialReturnUrl={sanitizeReturnUrl(resolveSingleSearchParam(params?.returnUrl))}
      resetStatus={resolveSingleSearchParam(params?.reset)}
      emailVerification={emailVerification}
      sessionExpired={Boolean(params?.expired)}
    />
  )
}
