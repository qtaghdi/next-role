import { Button } from '@oddmash/ui/button'
import { Input } from '@oddmash/ui/input'
import { useMutation } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useState } from 'react'
import { Link } from 'react-router'
import { z } from 'zod'
import { useDraftGuard } from '../../app/leave-guard'
import { ErrorMessage, StableButtonLabel } from './controls'
import { rpc, useWorkspaceMutation } from './data'
import { PageHeading } from './presentation'
import { maxImportSize } from './import-schema'

const archive = z.strictObject({
  document_id:z.uuid().transform((id) => id.toLowerCase()),version_id:z.uuid().transform((id) => id.toLowerCase()),
  name:z.string().trim().min(1).max(160),markdown:z.string().min(1).max(100000).refine((text) => Boolean(text.trim())),
})
const input = z.strictObject({version:z.literal(1),archives:z.array(archive).min(1).max(25)})
const result = z.object({preview:z.string(),rows:z.array(z.object({
  document_id:z.uuid(),name:z.string(),status:z.enum(['create','duplicate','review']),
}))})
const status = {create:'새 원문',duplicate:'이미 보관함',review:'기존 자료와 충돌 · 건너뜀'}

export const ImportNotionArchives = ({client}: { client: SupabaseClient }) => {
  const [error,setError] = useState<unknown>(null)
  const [report,setReport] = useState<(z.infer<typeof result> & {entries:z.infer<typeof archive>[]}) | null>(null)
  const [done,setDone] = useState<number>()
  useDraftGuard(done === undefined && Boolean(report?.rows.some((row) => row.status==='create')))
  const preview = useMutation({mutationFn:async (file:File) => {
    if (file.size > maxImportSize) throw new Error('1 MiB 이하의 JSON을 사용하세요.')
    const parsed = input.safeParse(JSON.parse(await file.text()))
    if (!parsed.success) throw new Error('Notion 원문 가져오기용 JSON을 선택하세요.')
    const entries = parsed.data.archives
    return {...await rpc(client,'workspace_notion_archive_import',result,{entries}),entries}
  }})
  const apply = useWorkspaceMutation(async (current:NonNullable<typeof report>) => {
    const reply = await rpc(client,'workspace_notion_archive_import',z.object({created:z.number()}),{
      entries:current.entries,expected_preview:current.preview,
    })
    setDone(reply.created)
  })
  return <div className="nr-document-page">
    <PageHeading title="Notion 원문 가져오기" description="참고 페이지와 템플릿을 보관해요. 이 원문은 실제 공고나 제출본에 포함되지 않아요."
      action={<Link className="nr-secondary-link" to="/documents">제출 자료로</Link>} />
    <section className="nr-reading-section">
      <label htmlFor="notion-archive-file" className="font-medium">Notion 원문 JSON</label>
      <Input id="notion-archive-file" className="max-w-full" type="file" accept=".json,application/json"
        disabled={preview.isPending || apply.isPending} onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          setReport(null)
          setDone(undefined)
          setError(null)
          apply.reset()
          preview.mutate(file,{onSuccess:setReport,onError:(reason) =>
            setError(reason instanceof SyntaxError ? new Error('JSON 형식을 확인해 주세요.') : reason)})
        }} />
      <ErrorMessage error={error ?? apply.error} />
      {preview.isPending && <p role="status">원문을 검토하는 중이에요.</p>}
    </section>
    {report && <section className="nr-reading-section" aria-label="원문 검토 결과">
      <h2 className="font-semibold">원문 검토 결과</h2>
      <ul className="space-y-1 break-words">{report.rows.map((row) =>
        <li key={row.document_id}>{row.name} · {status[row.status]}</li>)}</ul>
      {done !== undefined ? <p role="status">{done}개 원문을 보관했어요.</p> : <div>
        <Button disabled={apply.isPending || !report.rows.some((row) => row.status==='create')} onClick={() => apply.mutate(report)}>
          <StableButtonLabel pending={apply.isPending} text="새 원문 모두 보관" pendingText="보관 중…" />
        </Button>
      </div>}
    </section>}
  </div>
}
