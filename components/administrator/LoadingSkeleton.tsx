'use client'

export function LoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-8 w-64 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
      <div className="bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-border p-6 space-y-4">
        <div className="h-6 w-48 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-10 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
          ))}
        </div>
      </div>
      <div className="bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-border p-6">
        {[1, 2, 3].map(i => (
          <div key={i} className="h-16 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse mb-4" />
        ))}
      </div>
    </div>
  )
}
