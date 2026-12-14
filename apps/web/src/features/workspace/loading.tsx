import { Skeleton } from '@oddmash/ui/skeleton'
import type { ReactNode } from 'react'

export const Placeholder = ({ className = '' }: { className?: string }) =>
  <Skeleton className={`nr-placeholder ${className}`} />

export const LoadingRegion = ({ label, children }: { label: string; children: ReactNode }) => <>
  <p role="status" className="sr-only">{label}</p>
  <div aria-hidden="true">{children}</div>
</>

export const LoadingRows = ({ label, count = 2 }: { label: string; count?: number }) =>
  <LoadingRegion label={label}>
    <ul className="m-0 list-none divide-y divide-line p-0">
      {Array.from({ length:count },(_,index) => <li key={index} className="flex items-center gap-3 py-3">
        <Placeholder className="size-8 shrink-0" />
        <div className="min-w-0 flex-1 space-y-2">
          <Placeholder className="h-3 w-36 max-w-full" />
          <Placeholder className="h-2.5 w-24 max-w-full" />
        </div>
      </li>)}
    </ul>
  </LoadingRegion>
