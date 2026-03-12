import { LoginForm } from './components/LoginForm'

interface LoginPageProps {
  searchParams?: Promise<{
    returnUrl?: string | string[]
    reset?: string | string[]
  }>
}

function resolveSingleSearchParam(value?: string | string[]): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = searchParams ? await searchParams : undefined

  return (
    <LoginForm
      initialReturnUrl={resolveSingleSearchParam(params?.returnUrl)}
      resetStatus={resolveSingleSearchParam(params?.reset)}
    />
  )
}
