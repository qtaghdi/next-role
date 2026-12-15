import { applicationQueries, invalidateWorkspace } from '../workspace/data'
import { Button } from '@oddmash/ui/button'
import { Input } from '@oddmash/ui/input'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router'
import { z } from 'zod'
import { applicationPageLabel, usePageTitle } from '../../app/page-title'
import { useDraftGuard } from '../../app/leave-guard'
import { applicationFormSchema } from './model'
import type { ApplicationForm, ApplicationGateway } from './model'
import { LoadingRegion, LoadingRows, Placeholder } from '../workspace/loading'
import { StableButtonLabel } from '../workspace/controls'
import { AddApplicationLink, ApplicationBreadcrumb, PageHeading, useApplicationListSearch } from '../workspace/presentation'

const listKey = ['applications'] as const
type GatewayProps = { gateway: ApplicationGateway }
const retryButton = (retry: () => void) => <Button onClick={retry}>다시 시도</Button>

export const ApplicationList = ({ gateway }: GatewayProps) => {
  const result = useQuery({ queryKey: listKey, queryFn: gateway.list })
  return (
    <section className="space-y-5">
      <PageHeading title="공고" action={<AddApplicationLink />} />
      {result.isPending && <LoadingRows label="공고를 불러오는 중이에요." count={3} />}
      {result.isError && <div className="space-y-3"><p role="alert">공고를 불러오지 못했어요.</p>{retryButton(() => void result.refetch())}</div>}
      {result.data && result.data.length === 0 && <p>첫 공고를 추가해 보세요.</p>}
      {result.data && result.data.length > 0 && (
        <ul className="list-none divide-y divide-neutral-500/30 p-0">
          {result.data.map((row) => (
            <li key={row.id}>
              <Link className="block py-4" to={`/applications/${row.id}`}>
                <span className="block font-semibold">{row.company_name}</span>
                {row.title && <span className="block text-sm text-muted">{row.title}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export const ApplicationCreate = ({ gateway }: GatewayProps) => {
  const navigate = useNavigate()
  const listSearch = useApplicationListSearch()
  const queryClient = useQueryClient()
  const pendingRequest = useRef<{ fingerprint: string; id: string } | null>(null)
  const {
    register, handleSubmit, formState: { errors, isDirty, isSubmitting },
  } = useForm<ApplicationForm>({
    resolver: zodResolver(applicationFormSchema),
    defaultValues: { companyName: '', title: '', postingUrl: '' },
  })
  const markDraft = useDraftGuard(isDirty)
  const mutation = useMutation({
    mutationFn: (input: ApplicationForm) => {
      const fingerprint = JSON.stringify(input)
      if (pendingRequest.current?.fingerprint !== fingerprint) {
        pendingRequest.current = { fingerprint, id: crypto.randomUUID() }
      }
      return gateway.create(input, pendingRequest.current.id)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey })
      void invalidateWorkspace(queryClient,applicationQueries)
    },
  })

  return (
    <section className="nr-application-create space-y-5">
      <ApplicationBreadcrumb current="공고 추가" />
      <PageHeading title="공고 추가" />
      <form className="nr-application-create-form" noValidate onSubmit={handleSubmit(async (values) => {
        try {
          const id = await mutation.mutateAsync(values)
          markDraft(false)
          void navigate(`/applications/${id}`, { state:{ listSearch } })
        } catch { /* Error is rendered below. */ }
      })}>
        <div className="nr-application-create-field">
          <label htmlFor="company-name">회사명<small aria-hidden="true">필수</small></label>
          <Input id="company-name" required disabled={isSubmitting} {...register('companyName')} aria-invalid={Boolean(errors.companyName)} aria-describedby={errors.companyName ? 'company-error' : undefined} />
          {errors.companyName && <p id="company-error" role="alert">{errors.companyName.message}</p>}
        </div>
        <div className="nr-application-create-field">
          <label htmlFor="posting-title">공고명</label>
          <Input id="posting-title" disabled={isSubmitting} {...register('title')} aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? 'title-error' : undefined} />
          {errors.title && <p id="title-error" role="alert">{errors.title.message}</p>}
        </div>
        <div className="nr-application-create-field">
          <label htmlFor="posting-url">공고 링크</label>
          <Input id="posting-url" type="url" disabled={isSubmitting} {...register('postingUrl')} aria-invalid={Boolean(errors.postingUrl)} aria-describedby={errors.postingUrl ? 'url-error' : undefined} />
          {errors.postingUrl && <p id="url-error" role="alert">{errors.postingUrl.message}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={isSubmitting}><StableButtonLabel pending={isSubmitting} text="저장" /></Button>
          <Link to={{ pathname:'/applications',search:listSearch }} className="rounded-md px-3 py-1.5 text-sm font-medium text-muted no-underline hover:bg-soft hover:text-ink">취소</Link>
        </div>
        {mutation.isError && <p role="alert">{mutation.error.message}</p>}
      </form>
    </section>
  )
}

export const ApplicationDetails = ({ gateway }: GatewayProps) => {
  const { id } = useParams()
  const parsed = z.uuid().safeParse(id)
  const result = useQuery({
    queryKey: [...listKey, id],
    queryFn: () => parsed.success ? gateway.get(parsed.data) : Promise.resolve(null),
  })
  usePageTitle(applicationPageLabel(result.data?.company_name,result.data?.title))
  if (result.isPending) return <article className="nr-detail nr-application-document">
    <ApplicationBreadcrumb current="공고 상세" />
    <LoadingRegion label="공고를 불러오는 중이에요.">
      <div className="space-y-2"><Placeholder className="h-8 w-40" /><Placeholder className="h-4 w-28" /></div>
    </LoadingRegion>
  </article>
  if (result.isError && result.data === undefined) return <div className="space-y-3"><p role="alert">공고를 불러오지 못했어요.</p>{retryButton(() => void result.refetch())}</div>
  if (!result.data) return <p>공고를 찾을 수 없어요.</p>
  const row = result.data
  return (
    <article className="nr-detail nr-application-document">
      <ApplicationBreadcrumb current={row.company_name} />
      <header className="nr-application-header">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight">{row.company_name}</h1>
          {row.title && <p className="text-sm text-muted">{row.title}</p>}
        </div>
        {row.posting_url && (
          <a className="inline-block underline underline-offset-4" href={row.posting_url} target="_blank" rel="noreferrer">공고 링크 열기</a>
        )}
      </header>
      <section aria-labelledby="checklist-heading" className="nr-reading-section">
        <h2 id="checklist-heading" className="text-lg font-semibold">지원 체크리스트</h2>
        <ul className="list-disc space-y-2 ps-5">
          {row.checklist.map((item) => <li key={item.id}>{item.label}{item.checked ? ' (완료)' : ''}</li>)}
        </ul>
      </section>
    </article>
  )
}
