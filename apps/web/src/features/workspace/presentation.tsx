import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Plus } from 'lucide-react'
import { Link } from 'react-router'

export const Icon = ({ icon: Graphic, className = 'size-4' }: { icon: LucideIcon; className?: string }) =>
  <Graphic aria-hidden="true" className={className} strokeWidth={1.75} />

export const PageHeading = ({ title, description, action }: { title: string; description?: string; action?: ReactNode }) =>
  <header className="flex flex-wrap items-start justify-between gap-4 pb-2">
    <div className="space-y-1.5">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {description && <p className="text-sm leading-relaxed text-muted">{description}</p>}
    </div>
    {action}
  </header>

export const AddApplicationLink = () => <Link to="/applications/new" className="nr-primary">
  <Icon icon={Plus} />공고 추가
</Link>

export const SectionHeading = ({ title, icon, action }: { title: string; icon: LucideIcon; action?: ReactNode }) =>
  <div className="flex flex-wrap items-center justify-between gap-3">
    <h2 className="flex items-center gap-2 text-base font-semibold"><Icon icon={icon} className="size-4 text-muted" />{title}</h2>
    {action}
  </div>
