/**
 * Login Skeleton Component
 * 
 * Login sahifasi yuklanayotganda ko'rsatiladigan skeleton
 */

'use client'

import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card"

export function LoginSkeleton() {
  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader className="text-center">
        <CardTitle className="text-3xl font-bold tracking-tight">CRMFY</CardTitle>
        <CardDescription>Yuklanmoqda...</CardDescription>
      </CardHeader>
      <CardContent 
        className="space-y-6" 
        role="status" 
        aria-busy="true" 
        aria-live="polite"
        aria-label="Login forma yuklanmoqda"
      >
        <div className="space-y-2">
          <div className="h-4 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
          <div className="h-10 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
        </div>
        <div className="space-y-2">
          <div className="h-4 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
          <div className="h-10 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
        </div>
        <div className="h-11 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
      </CardContent>
    </Card>
  )
}
