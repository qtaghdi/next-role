import { Breadcrumbs } from '@oddmash/ui/breadcrumbs'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ChevronRight, Plus } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import type { LinkProps } from 'react-router'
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

type BreadcrumbParent = Pick<LinkProps, 'to' | 'state'> & { label: string }

export const WorkspaceBreadcrumb = ({ parents, current }: { parents: readonly BreadcrumbParent[]; current: string }) =>
  <Breadcrumbs className="nr-crumbs" aria-label="현재 위치">
    {parents.map(({ label, to, state }, index) => <li key={typeof to === 'string' ? to : to.pathname}>
      {index > 0 && <Icon icon={ChevronRight} className="size-3 shrink-0" />}
      <Link to={to} state={state}>{label}</Link>
    </li>)}
    <li><Icon icon={ChevronRight} className="size-3 shrink-0" /><span aria-current="page">{current}</span></li>
  </Breadcrumbs>

export const ApplicationBreadcrumb = ({ current }: { current: string }) => {
  const search = useApplicationListSearch()
  return <WorkspaceBreadcrumb current={current} parents={[{label:'공고',to:{pathname:'/applications',search}}]} />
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
