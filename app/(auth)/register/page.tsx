'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Loader2 } from 'lucide-react'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'

interface RegisterFormData {
  email: string
  password: string
  name: string
  workspaceName: string
}

interface RegisterError {
  error: string
  issues?: { fieldErrors?: Record<string, string[]> }
}

export default function RegisterPage() {
  const router = useRouter()
  const [formData, setFormData] = useState<RegisterFormData>({
    email: '',
    password: '',
    name: '',
    workspaceName: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const res = await fetchWithCsrf('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })

      if (!res.ok) {
        const data = (await res.json()) as RegisterError
        setError(data.error || 'Registration failed')
        return
      }

      router.replace('/dashboard')
      router.refresh()
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader className="text-center">
          <CardTitle className="text-3xl font-bold tracking-tight">CRMFY</CardTitle>
          <CardDescription>Agentligingiz uchun CRM tizimini ishga tushiring</CardDescription>
        </CardHeader>

      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-5">
          {error && (
            <div className="bg-destructive/10 border border-destructive/20 text-destructive px-4 py-3 rounded-xl text-sm animate-in fade-in slide-in-from-top-1">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="name">Ismingiz</Label>
            <Input
              id="name"
              type="text"
              value={formData.name}
              onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Isfandiyor"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData((prev) => ({ ...prev, email: e.target.value }))}
              placeholder="misol@mail.com"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Parol</Label>
            <Input
              id="password"
              type="password"
              required
              minLength={12}
              value={formData.password}
              onChange={(e) => setFormData((prev) => ({ ...prev, password: e.target.value }))}
              placeholder="Kamida 12 ta belgi, katta-kichik harf, raqam va maxsus belgi"
            />
          </div>

          <div className="space-y-2">
              <Label htmlFor="workspaceName">Agentlik nomi</Label>
              <Input
                id="workspaceName"
                type="text"
                value={formData.workspaceName}
                onChange={(e) => setFormData((prev) => ({ ...prev, workspaceName: e.target.value }))}
                placeholder="Study Abroad Agency"
                required
              />
            </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-11 font-bold"
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Hisob ochilmoqda...
              </>
            ) : "Hisob ochish"}
          </Button>
        </CardContent>
      </form>

      <CardFooter className="flex justify-center border-t py-6">
        <p className="text-neutral-500 dark:text-neutral-400 text-sm">
          Akkauntingiz bormi?{' '}
          <Link href="/login" className="text-orange-500 hover:underline font-semibold">
            Kirish
          </Link>
        </p>
      </CardFooter>
    </Card>
  )
}
