import { Button } from '@oddmash/ui/button'
import { Input } from '@oddmash/ui/input'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router'
import { z } from 'zod'
import { applicationFormSchema } from './model'
import type { ApplicationForm, ApplicationGateway } from './model'
import { StableButtonLabel } from '../workspace/controls'
import { ApplicationBreadcrumb, useApplicationListSearch } from '../workspace/presentation'

const listKey = ['applications'] as const
type GatewayProps = { gateway: ApplicationGateway }
const retryButton = (retry: () => void) => <Button onClick={retry}>다시 시도</Button>

export const ApplicationList = ({ gateway }: GatewayProps) => {
  const result = useQuery({ queryKey: listKey, queryFn: gateway.list })
  return (
    <section className="space-y-5">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">공고</h1>
        <Link className="font-semibold underline underline-offset-4" to="/applications/new">공고 추가</Link>
      </header>
      {result.isPending && <p role="status">공고를 불러오는 중이에요.</p>}
      {result.isError && <div className="space-y-3"><p role="alert">공고를 불러오지 못했어요.</p>{retryButton(() => void result.refetch())}</div>}
      {result.isSuccess && result.data.length === 0 && <p>첫 공고를 추가해 보세요.</p>}
      {result.isSuccess && result.data.length > 0 && (
        <ul className="list-none divide-y divide-neutral-500/30 p-0">
          {result.data.map((row) => (
            <li key={row.id}>
              <Link className="block py-4" to={`/applications/${row.id}`}>
                <span className="block font-semibold">{row.company_name}</span>
                {row.title && <span className="block text-sm opacity-75">{row.title}</span>}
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
    register, handleSubmit, formState: { errors, isSubmitting },
  } = useForm<ApplicationForm>({
    resolver: zodResolver(applicationFormSchema),
    defaultValues: { companyName: '', title: '', postingUrl: '' },
  })
  const mutation = useMutation({
    mutationFn: (input: ApplicationForm) => {
      const fingerprint = JSON.stringify(input)
      if (pendingRequest.current?.fingerprint !== fingerprint) {
        pendingRequest.current = { fingerprint, id: crypto.randomUUID() }
      }
      return gateway.create(input, pendingRequest.current.id)
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: listKey })
      void navigate(`/applications/${id}`, { state:{ listSearch } })
    },
  })

  return (
    <section className="max-w-xl space-y-6">
      <ApplicationBreadcrumb current="공고 추가" />
      <h1 className="text-3xl font-semibold">공고 추가</h1>
      <form className="space-y-5" noValidate onSubmit={handleSubmit(async (values) => {
        try { await mutation.mutateAsync(values) } catch { /* Error is rendered below. */ }
      })}>
        <div className="grid gap-2">
          <label htmlFor="company-name">회사명 (필수)</label>
          <Input id="company-name" required {...register('companyName')} aria-invalid={Boolean(errors.companyName)} aria-describedby={errors.companyName ? 'company-error' : undefined} />
          {errors.companyName && <p id="company-error" role="alert">{errors.companyName.message}</p>}
        </div>
        <div className="grid gap-2">
          <label htmlFor="posting-title">공고명</label>
          <Input id="posting-title" {...register('title')} aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? 'title-error' : undefined} />
          {errors.title && <p id="title-error" role="alert">{errors.title.message}</p>}
        </div>
        <div className="grid gap-2">
          <label htmlFor="posting-url">공고 링크</label>
          <Input id="posting-url" type="url" {...register('postingUrl')} aria-invalid={Boolean(errors.postingUrl)} aria-describedby={errors.postingUrl ? 'url-error' : undefined} />
          {errors.postingUrl && <p id="url-error" role="alert">{errors.postingUrl.message}</p>}
        </div>
        {mutation.isError && <p role="alert">{mutation.error.message}</p>}
        <div className="flex items-center gap-4">
          <Button type="submit" disabled={isSubmitting}><StableButtonLabel pending={isSubmitting} text="저장" /></Button>
          <Link to={{ pathname:"/applications",search:listSearch }} className="underline underline-offset-4">취소</Link>
        </div>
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
  if (result.isPending) return <p role="status">공고를 불러오는 중이에요.</p>
  if (result.isError) return <div className="space-y-3"><p role="alert">공고를 불러오지 못했어요.</p>{retryButton(() => void result.refetch())}</div>
  if (!result.data) return <p>공고를 찾을 수 없어요.</p>
  const row = result.data
  return (
    <article className="space-y-7">
      <ApplicationBreadcrumb current={row.company_name} />
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold">{row.company_name}</h1>
        {row.title && <p>{row.title}</p>}
        {row.posting_url && (
          <a className="inline-block underline underline-offset-4" href={row.posting_url} target="_blank" rel="noreferrer">공고 링크 열기</a>
        )}
      </header>
      <section aria-labelledby="checklist-heading" className="space-y-3">
        <h2 id="checklist-heading" className="text-lg font-semibold">지원 체크리스트</h2>
        <ul className="list-disc space-y-2 ps-5">
          {row.checklist.map((item) => <li key={item.id}>{item.label}{item.checked ? ' (완료)' : ''}</li>)}
        </ul>
      </section>
    </article>
  )
}
