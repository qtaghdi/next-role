import { Button } from '@oddmash/ui/button'
import { ClipboardButton } from '@oddmash/ui/clipboard-button'
import { Layers3 } from 'lucide-react'
import { useState } from 'react'
import Markdown from 'react-markdown'
import { Link } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { ErrorMessage, Field, Fold, Note, QueryError, SaveForm } from './controls'
import { readText, rpc, useWorkspaceMutation, useWorkspaceQuery } from './data'
import { LoadingRows } from './loading'
import { Icon, PageHeading } from './presentation'

const template = z.object({id:z.uuid(),name:z.string(),archive_at:z.string().nullable(),version:z.number().int(),body:z.string()})
type Template = z.infer<typeof template>
type Change = 'create' | 'edit' | 'archive' | 'restore'
const changeTemplate = (client: SupabaseClient, operation: Change, payload: object) =>
  rpc(client,'workspace_template_change',z.object({id:z.uuid()}),{operation,payload})

const readableMarkdown = (body: string) => body
  .replace(/^([\t ]*[-*+] )\[([ xX])\] /gm,(_,bullet:string,checked:string) => bullet + (checked === ' ' ? '☐ ' : '☑ '))
  .replace(/<b>([^<>\n]+)<\/b>/gi,'**$1**')
  .replace(/<code>([^<>`\n]+)<\/code>/gi,'`$1`')

const TemplateEditor = ({client,item,close}: {client:SupabaseClient;item?:Template;close:()=>void}) => {
  const save = useWorkspaceMutation((form:FormData) => changeTemplate(client,item ? 'edit' : 'create',{
    id:item?.id,version:item?.version,name:readText(form,'name'),body:String(form.get('body') ?? ''),
  }))
  return <SaveForm pending={save.isPending} error={save.error} text={item ? '변경 저장' : '템플릿 만들기'} onSubmit={async (form) => {
    await save.mutateAsync(form)
    close()
  }} after={<Button variant="ghost" onClick={close} disabled={save.isPending}>취소</Button>}>
    <Field name="name" label="이름" maxLength={160} defaultValue={item?.name} required />
    <Note name="body" label="내용" rows={12} maxLength={100000} defaultValue={item?.body} required />
  </SaveForm>
}

const TemplateItem = ({client,item}: {client: SupabaseClient;item: Template}) => {
  const [editing,setEditing] = useState(false)
  const toggleArchive = useWorkspaceMutation(() => changeTemplate(client,item.archive_at ? 'restore' : 'archive',{id:item.id}))
  return <article aria-label={item.name} className="nr-reading-section">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 break-words font-semibold">{item.name}</h2>
      {!editing && <div className="flex flex-wrap gap-1">
        {!item.archive_at && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>수정</Button>}
        <Button size="sm" variant="ghost" disabled={toggleArchive.isPending} onClick={() => toggleArchive.mutate()}>
          {item.archive_at ? '복원' : '보관'}
        </Button>
      </div>}
    </header>
    {editing ? <TemplateEditor client={client} item={item} close={() => setEditing(false)} /> :
      <Fold title="내용 보기"><div className="nr-template-prose">
        <Markdown skipHtml components={{
          img:({alt}) => alt ? <span>{alt}</span> : null,
          a:({href,children}) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
        }}>{readableMarkdown(item.body)}</Markdown>
        <ClipboardButton size="sm" variant="secondary" className="justify-self-start" text={item.body}
          labels={{idle:'내용 복사',pending:'복사 중…',copied:'복사됨',error:'복사 실패'}} />
      </div></Fold>}
    <ErrorMessage error={toggleArchive.error} />
  </article>
}

const TemplatesPage = ({client}: {client:SupabaseClient}) => {
  const templates = useWorkspaceQuery(client,'workspace_templates',z.array(template))
  const [creating,setCreating] = useState(false)
  const [archived,setArchived] = useState(false)
  const shown = templates.data?.filter(item => Boolean(item.archive_at) === archived)
  return <section className="nr-document-page">
    <PageHeading title="템플릿" action={<Link to="/documents" className="nr-secondary-link">제출 자료</Link>} />
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex gap-1" role="group" aria-label="템플릿 범위">
        <Button size="sm" variant="ghost" aria-pressed={!archived} onClick={() => setArchived(false)}>템플릿</Button>
        <Button size="sm" variant="ghost" aria-pressed={archived} onClick={() => setArchived(true)}>보관함</Button>
      </div>
      {!creating && <Button size="sm" onClick={() => setCreating(true)}><Icon icon={Layers3} />새 템플릿</Button>}
    </div>
    {creating && <TemplateEditor client={client} close={() => { setCreating(false); setArchived(false) }} />}
    {templates.isPending ? <LoadingRows label="템플릿을 불러오는 중이에요." /> :
      <QueryError error={templates.error} retry={() => void templates.refetch()} />}
    {shown?.length === 0 && <p className="text-sm text-muted">{archived ? '보관한 템플릿 없음' : '등록한 템플릿 없음'}</p>}
    {shown?.map(item => <TemplateItem key={item.id} client={client} item={item} />)}
  </section>
}

export default TemplatesPage
