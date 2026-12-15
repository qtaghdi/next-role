import { Button } from '@oddmash/ui/button'
import { useToast } from '@oddmash/ui/toast-provider'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link2 } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { z } from 'zod'
import { rpc } from './data'
import { ConfirmAction, ErrorMessage } from './controls'
import { PageHeading, SectionHeading } from './presentation'

export const aiEnabled = import.meta.env.VITE_NEXT_ROLE_AI_ENABLED === 'true'
const connectionKey = ['external-ai-connection']

export const AiSettings = ({ client }: { client: SupabaseClient }) => {
  const { showToast } = useToast()
  const cache = useQueryClient()
  const connection = useQuery({
    queryKey: connectionKey,
    queryFn: () => rpc(client, 'workspace_ai_connected', z.boolean()),
  })
  const disconnect = useMutation({
    mutationFn: () => rpc(client, 'workspace_ai_disconnect', z.null()),
    onSuccess: () => {
      cache.setQueryData(connectionKey, false)
      showToast({ title: 'AI 연결을 해제했어요.', tone: 'success' })
    },
  })
  return <section className="nr-reading-section">
    <SectionHeading title="외부 AI" icon={Link2} />
    {connection.isPending && <p role="status" className="text-sm text-muted">연결 상태를 확인하는 중이에요.</p>}
    {connection.data === false && <p className="text-sm text-muted">ChatGPT 플러그인에서 Next Role 연결을 시작하세요.</p>}
    {connection.data && <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm">공고 요약, 일정 조회 및 공고 초안 연결됨</p>
      <ConfirmAction label={disconnect.isPending ? '연결 해제 중…' : '연결 해제'}
        title="외부 AI 연결을 해제할까요?" detail="연결한 AI의 접근 권한과 검토 중인 AI 초안이 삭제돼요."
        confirmLabel="연결 해제" destructive disabled={disconnect.isPending} onConfirm={() => disconnect.mutate()} />
    </div>}
    <ErrorMessage error={connection.error ?? disconnect.error} />
  </section>
}

const approvalReply = z.object({ redirect: z.url({ protocol: /^https$/ }) })

export const AiAuthorize = ({ client }: { client: SupabaseClient }) => {
  const [params] = useSearchParams()
  const approval = useMutation({
    mutationFn: async (decision: 'approve' | 'deny') => {
      const { data } = await client.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error('다시 로그인해 주세요.')
      const query = new URLSearchParams(params)
      query.set('action', 'authorize')
      query.set('decision', decision)
      const response = await fetch('/api/ai-oauth?' + query.toString(), {
        method: 'POST', headers: { Authorization: 'Bearer ' + token },
      })
      if (!response.ok) throw new Error('연결 요청을 처리하지 못했어요. ChatGPT에서 연결을 다시 시작하세요.')
      const { redirect } = approvalReply.parse(await response.json())
      window.location.assign(redirect)
    },
  })
  return <section className="nr-document-page">
    <PageHeading title="외부 AI 연결" />
    <div className="nr-reading-section">
      <p>연결한 AI가 내 공고 요약과 일정을 조회하고 가져오기 초안을 만들 수 있어요.</p>
      <p className="text-sm text-muted">초안은 Next Role에서 검토한 후 저장해요. 연결은 설정에서 언제든 해제할 수 있어요.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={approval.isPending} onClick={() => approval.mutate('approve')}>연결 허용</Button>
        <Button disabled={approval.isPending} variant="danger" onClick={() => approval.mutate('deny')}>연결 거절</Button>
      </div>
      <ErrorMessage error={approval.error} />
    </div>
  </section>
}
