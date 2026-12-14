import { Button } from '@oddmash/ui/button'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CalendarDays } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { desktop, openAuthUrl } from '../../platform/desktop'
import { calendarAvailable, calendarRequest, requestDailyCalendarSync } from '../../platform/calendar-sync'
import { ConfirmAction, StableButtonLabel } from './controls'
import { LoadingRegion, Placeholder } from './loading'
import { displayDate } from './data'
import { SectionHeading } from './presentation'

const statusKey = ['google-calendar']
const outcomes = {
  connected: 'Google 계정을 연결했어요.',
  canceled: '계정 연결을 취소했어요. 기존 연결은 유지돼요.',
  expired: '계정 연결 요청이 만료됐어요. 설정에서 다시 시도해 주세요.',
  busy: '다른 동기화가 진행 중이에요. 잠시 후 다시 연결해 주세요.',
  failed: 'Google 계정 연결을 완료하지 못했어요. 기존 연결 상태를 확인해 주세요.',
}

export const useCalendarAutoSync = (client: SupabaseClient) => {
  const cache = useQueryClient()
  useEffect(() => {
    if (!calendarAvailable) return
    let active = true
    const sync = () => { void requestDailyCalendarSync(client).then(result => {
      if (active && result) void cache.invalidateQueries({queryKey:statusKey})
    }) }
    sync()
    window.addEventListener('focus',sync)
    document.addEventListener('visibilitychange',sync)
    const timer = window.setInterval(sync,60_000)
    return () => {
      active = false
      window.removeEventListener('focus',sync)
      document.removeEventListener('visibilitychange',sync)
      window.clearInterval(timer)
    }
  }, [cache, client])
}

export const CalendarSettings = ({ client }: { client: SupabaseClient }) => {
  const cache = useQueryClient()
  const [search, setSearch] = useSearchParams()
  const [notice, setNotice] = useState('')
  const status = useQuery({ queryKey: statusKey, queryFn: () => calendarRequest(client, 'status'), enabled: calendarAvailable })
  const connection = status.data?.connection
  const outcome = search.get('calendar')
  useEffect(() => {
    if (!outcome) return
    if (Object.hasOwn(outcomes, outcome)) setNotice(outcomes[outcome as keyof typeof outcomes])
    setSearch(previous => { const next = new URLSearchParams(previous); next.delete('calendar'); return next }, { replace: true })
  }, [outcome, setSearch])

  const connect = useMutation({
    mutationFn: async () => {
      const result = await calendarRequest(client, 'connect')
      if (!result.url) throw new Error('Missing consent URL')
      await openAuthUrl(result.url)
    },
    onSuccess: () => { if (desktop) setNotice('브라우저에서 Google 계정 연결을 마친 뒤 이 창으로 돌아오세요.') },
  })
  const sync = useMutation({
    mutationFn: () => calendarRequest(client, 'sync'),
    onSuccess: (result) => {
      cache.setQueryData(statusKey, result)
      setNotice(result.connection?.syncFailed ? '' : '일정을 동기화했어요.')
    },
  })
  const disconnect = useMutation({
    mutationFn: () => calendarRequest(client, 'disconnect'),
    onSuccess: (result) => {
      cache.setQueryData(statusKey, result)
      setNotice(result.cleanupFailed
        ? '연결은 해제했지만 기존 Google 캘린더의 일정은 지우지 못했어요. 이전 계정에서 Next Role 캘린더를 확인하세요.'
        : 'Google 캘린더 연결을 해제했어요.')
    },
  })

  if (!calendarAvailable) return null
  const busy = connect.isPending || sync.isPending || disconnect.isPending
  return <section className="space-y-3">
    <SectionHeading title="캘린더 연동" icon={CalendarDays} />
    <p className="text-sm text-muted">앱을 열면 하루에 한 번 동기화해요.</p>
    <div role="status" className={notice ? 'text-sm' : 'sr-only'}>{notice}</div>
    {status.isPending && <LoadingRegion label="캘린더 연결을 확인하는 중이에요.">
      <div className="space-y-3">
        <Placeholder className="h-5 w-48 max-w-full" /><Placeholder className="h-5 w-32" />
        <div className="flex flex-wrap gap-2"><Placeholder className="h-8 w-24" /><Placeholder className="h-8 w-24" /></div>
      </div>
    </LoadingRegion>}
    {(status.isError || connect.isError || disconnect.isError || sync.isError) && <div className="space-y-2">
      <p role="alert" className="text-sm">캘린더 요청에 실패했어요. 다시 시도해 주세요.</p>
      {status.isError && <Button size="sm" variant="secondary" onClick={() => void status.refetch()}>연결 다시 확인</Button>}
    </div>}
    {status.data && (connection ? <>
      <p className="break-all text-sm"><strong>연결된 Google 계정</strong> · {connection.email}</p>
      <p className="text-sm text-muted">{connection.syncedAt ? '최근 동기화 · ' + displayDate(null, connection.syncedAt) : '동기화 전'}</p>
      {connection.syncFailed && <p role="alert" className="text-sm">일부 일정을 동기화하지 못했어요. 다시 시도하고 계속 실패하면 계정을 다시 연결하세요.</p>}
      {connection.cleanupFailed && <p role="alert" className="text-sm">이전 계정의 일정을 지우지 못했어요. 이전 Google 계정에서 Next Role 캘린더를 확인하세요.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setNotice(''); sync.mutate() }}>
          <StableButtonLabel pending={sync.isPending} text="지금 동기화" pendingText="동기화 중…" />
        </Button>
        <ConfirmAction label="캘린더 계정 변경" title="Google 캘린더 계정을 바꿀까요?"
          detail="새 Google 계정을 연결하면 이전 계정에서 Next Role이 만든 오늘 이후 일정을 정리해요. Next Role 로그인은 바뀌지 않아요."
          confirmLabel="Google 계정 선택" disabled={busy} onConfirm={() => connect.mutate()} />
        <ConfirmAction label="연결 해제" title="Google 캘린더 연결을 해제할까요?"
          detail="Google 캘린더에서 Next Role이 만든 오늘 이후 일정을 정리해요. Next Role 안의 지원 기록은 그대로예요."
          confirmLabel="연결 해제" disabled={busy} onConfirm={() => disconnect.mutate()} />
      </div>
    </> : <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setNotice(''); connect.mutate() }}>
      <StableButtonLabel pending={connect.isPending} text="Google 캘린더 연결" pendingText="Google로 이동 중…" />
    </Button>)}
    <details className="text-sm">
      <summary className="cursor-pointer">아이폰 기본 캘린더에 표시하기</summary>
      <p className="mt-2 text-muted">아이폰의 설정 → 앱 → 캘린더 → 캘린더 계정에서 위와 같은 Google 계정을 추가하세요. 캘린더 앱의 캘린더 목록에서 Next Role을 선택하면 돼요.</p>
    </details>
  </section>
}
