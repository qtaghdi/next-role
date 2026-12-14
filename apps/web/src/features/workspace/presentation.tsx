import { Breadcrumbs } from '@oddmash/ui/breadcrumbs'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ChevronRight, Plus } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { usePageTitle } from '../../app/page-title'

export const Icon = ({ icon: Graphic, className = 'size-4' }: { icon: LucideIcon; className?: string }) =>
  <Graphic aria-hidden="true" className={className} strokeWidth={1.75} />

export const PageHeading = ({ title, description, action }: { title: string; description?: string; action?: ReactNode }) => {
  usePageTitle(title)
  return <header className="nr-page-heading">
    <div className="space-y-1.5">
      <h1>{title}</h1>
      {description && <p className="text-sm leading-relaxed text-muted">{description}</p>}
    </div>
    {action}
  </header>
}

export const useApplicationListSearch = () => {
  const location = useLocation()
  const state = location.state as { listSearch?: unknown } | null
  return typeof state?.listSearch === 'string' ? state.listSearch : ''
}

export const ApplicationBreadcrumb = ({ current }: { current: string }) => {
  const search = useApplicationListSearch()
  return <Breadcrumbs className="nr-crumbs" aria-label="현재 위치">
    <li><Link to={{ pathname:'/applications',search }}>공고</Link></li>
    <li><Icon icon={ChevronRight} className="size-3" /><span aria-current="page">{current}</span></li>
  </Breadcrumbs>
}

export const AddApplicationLink = ({ listSearch }: { listSearch?: string }) => {
  const { pathname,search } = useLocation()
  return <Link to="/applications/new" state={pathname === '/applications' ? { listSearch:listSearch ?? search } : null} className="nr-primary">
    <Icon icon={Plus} />공고 추가
  </Link>
}

export const SectionHeading = ({ title, icon, action }: { title: string; icon: LucideIcon; action?: ReactNode }) =>
  <div className="flex flex-wrap items-center justify-between gap-3">
    <h2 className="flex items-center gap-2 text-base font-semibold"><Icon icon={icon} className="size-4 text-muted" />{title}</h2>
    {action}
  </div>
