import { SetupPasswordClient } from './SetupPasswordClient'

const TOKEN_REGEX = /^[a-f0-9]{64}$/i

type SetupPasswordSearchParams = {
  token?: string | string[]
}

interface SetupPasswordPageProps {
  searchParams: Promise<SetupPasswordSearchParams>
}

function normalizeToken(value: string | string[] | undefined): string {
  const token = Array.isArray(value) ? value[0] : value
  const normalized = token?.trim() ?? ''
  return TOKEN_REGEX.test(normalized) ? normalized : ''
}

export default async function SetupPasswordPage({ searchParams }: SetupPasswordPageProps) {
  const params = await searchParams
  const token = normalizeToken(params.token)

  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <SetupPasswordClient token={token} />
    </div>
  )
}
