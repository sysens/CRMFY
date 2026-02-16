import { Suspense } from 'react'
import { LoginSkeleton } from './components/LoginSkeleton'

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <Suspense fallback={<LoginSkeleton />}>{children}</Suspense>
}
