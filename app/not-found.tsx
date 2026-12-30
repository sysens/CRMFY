import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Sahifa topilmadi</CardTitle>
          <CardDescription>Havola noto&apos;g&apos;ri yoki sahifa boshqa manzilga ko&apos;chirilgan.</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild className="flex-1">
            <Link href="/dashboard">Bosh sahifaga qaytish</Link>
          </Button>
        </CardFooter>
      </Card>
    </main>
  )
}
