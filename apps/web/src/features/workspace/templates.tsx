import { Button } from '@oddmash/ui/button'
import { ClipboardButton } from '@oddmash/ui/clipboard-button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@oddmash/ui/tabs'
import { useToast } from '@oddmash/ui/toast-provider'
import { Plus } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { Link, useLocation, useNavigate } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { useLeaveGuard } from '../../app/leave-guard'
import { ErrorMessage, Field, Fold, Note, QueryError, SaveForm } from './controls'
import { readText, rpc, useWorkspaceMutation, useWorkspaceQuery } from './data'
import { LoadingRows } from './loading'
import { Icon, PageHeading, WorkspaceBreadcrumb } from './presentation'

const template = z.object({id:z.uuid(),name:z.string(),archive_at:z.string().nullable(),version:z.number().int(),body:z.string()})
type Template = z.infer<typeof template>
type Change = 'create' | 'edit' | 'archive' | 'restore'
const changeTemplate = (client: SupabaseClient, operation: Change, payload: object) =>
  rpc(client,'workspace_template_change',z.object({id:z.uuid()}),{operation,payload})

const readableMarkdown = (body: string) => body
  .replace(/^([\t ]*[-*+] )\[([ xX])\] /gm,(_,bullet:string,checked:string) => bullet + (checked === ' ' ? '☐ ' : '☑ '))
  .replace(/<b>([^<>\n]+)<\/b>/gi,'**$1**')
  .replace(/<code>([^<>`\n]+)<\/code>/gi,'`$1`')

const templateExcerpt = (item: Template) => {
  const line = readableMarkdown(item.body).split('\n')
    .map(value => value.trim().replace(/^(?:#{1,6}|[-*+]|\d+\.)\s+/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/<[^>]*>/g,'').replace(/[*_`]/g,''))
    .find(value => value && value !== item.name)
  const chars = Array.from(line ?? '')
  return chars.length > 110 ? chars.slice(0,110).join('') + '…' : line
}

const TemplateEditor = ({client,item,onSave,onCancel}: {client:SupabaseClient;item?:Template;onSave:()=>void;onCancel:()=>void}) => {
  const editor = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    editor.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus()
  },[])
  const save = useWorkspaceMutation((form:FormData) => changeTemplate(client,item ? 'edit' : 'create',{
    id:item?.id,version:item?.version,name:readText(form,'name'),body:String(form.get('body') ?? ''),
  }),['workspace_templates'])
  return <div ref={editor}><SaveForm pending={save.isPending} error={save.error} text={item ? '변경 저장' : '템플릿 만들기'} onSubmit={save.mutateAsync} onSaved={onSave} after={<Button variant="ghost" onClick={onCancel} disabled={save.isPending}>취소</Button>}>
    <Field name="name" label="이름" maxLength={160} defaultValue={item?.name} required />
    <Note name="body" label="내용" rows={12} maxLength={100000} defaultValue={item?.body} required />
  </SaveForm></div>
}

const TemplateItem = ({client,item,editing,edit,close,save}: {
  client: SupabaseClient; item: Template; editing: boolean; edit: (button: HTMLButtonElement) => void; close: () => void; save: () => void
}) => {
  const { showToast } = useToast()
  const toggleArchive = useWorkspaceMutation(async () => {
    await changeTemplate(client,item.archive_at ? 'restore' : 'archive',{id:item.id})
    showToast({title:item.archive_at ? '템플릿을 복원했어요.' : '템플릿을 보관했어요.',tone:'success',dedupeKey:'template-archive'})
  },['workspace_templates'])
  const excerpt = templateExcerpt(item)
  return <article aria-label={item.name} className="nr-reading-section">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 break-words font-semibold">{item.name}</h2>
      <div className="nr-workspace-actions">
        {!item.archive_at && <Button size="sm" variant="secondary" aria-expanded={editing}
          disabled={toggleArchive.isPending} onClick={event => editing ? close() : edit(event.currentTarget)}>수정</Button>}
        {!editing && <Button size="sm" variant="ghost" disabled={toggleArchive.isPending} onClick={() => toggleArchive.mutate()}>
          {item.archive_at ? '복원' : '보관'}
        </Button>}
      </div>
    </header>
    {!editing && excerpt && <p className="min-w-0 break-words text-sm text-muted">{excerpt}</p>}
    {editing ? <TemplateEditor client={client} item={item} onSave={save} onCancel={close} /> :
      <Fold title="내용 보기"><div className="nr-template-prose">
        <Markdown skipHtml components={{
          img:({alt}) => alt ? <span>{alt}</span> : null,
          a:({href,children}) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
        }}>{readableMarkdown(item.body)}</Markdown>
        <ClipboardButton size="sm" variant="secondary" className="justify-self-start" text={item.body}
          aria-label="내용 복사" announce={false}
          onCopied={() => showToast({ title:'내용을 복사했어요.', tone:'success', dedupeKey:'template-copy' })}
          onCopyError={() => showToast({ title:'내용을 복사하지 못했어요.', description:'본문에서 필요한 내용을 선택해 직접 복사해 주세요.', tone:'error', dedupeKey:'template-copy' })}
        >내용 복사</ClipboardButton>
      </div></Fold>}
    <ErrorMessage error={toggleArchive.error} />
  </article>
}

const templateScopes = [{key:'active',label:'템플릿'},{key:'archived',label:'보관함'}] as const
type TemplateScope = typeof templateScopes[number]['key']

export const TemplateCreatePage = ({ client }: { client: SupabaseClient }) => {
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useToast()
  const returnToList = () => {
    if (location.state?.fromTemplateList === true) void navigate(-1)
    else void navigate('/templates', { replace:true })
  }

  return <section className="nr-document-page">
    <div className="grid gap-2">
      <WorkspaceBreadcrumb current="새 템플릿" parents={[
        { label:'제출 자료', to:'/documents' },
        { label:'템플릿', to:'/templates' },
      ]} />
      <PageHeading title="새 템플릿" />
    </div>
    <TemplateEditor client={client} onCancel={returnToList} onSave={() => {
      showToast({ title:'템플릿을 만들었어요.', tone:'success', dedupeKey:'template-create' })
      returnToList()
    }} />
  </section>
}

const TemplatesPage = ({client}: {client:SupabaseClient}) => {
  const templates = useWorkspaceQuery(client,'workspace_templates',z.array(template))
  const { requestDiscard } = useLeaveGuard()
  const [scope,setScope] = useState<TemplateScope>('active')
  const [editor,setEditor] = useState<string | null>(null)
  const shown = templates.data?.filter(item => Boolean(item.archive_at) === (scope === 'archived'))
  const trigger = useRef<HTMLButtonElement>(null)

  const closeEditor = () => {
    setEditor(null)
    trigger.current?.focus({preventScroll:true})
  }
  const openEditor = (key: string, button: HTMLButtonElement) => requestDiscard(() => {
    trigger.current = button
    setEditor(key)
  })

  return <section className="nr-document-page">
    <div className="grid gap-2">
      <WorkspaceBreadcrumb current="템플릿" parents={[{label:'제출 자료',to:'/documents'}]} />
      <PageHeading title="템플릿" action={
        <Link className="nr-primary" to="/templates/new" state={{ fromTemplateList:true }}>
          <Icon icon={Plus} />새 템플릿
        </Link>
      } />
    </div>
    <Tabs value={scope} activationMode="manual" onValueChange={value => {
      if (value === scope || (value !== 'active' && value !== 'archived')) return
      requestDiscard(() => { setEditor(null); setScope(value) })
    }}>
      <TabsList aria-label="템플릿 범위">
        {templateScopes.map(({key,label}) => <TabsTrigger key={key} value={key}>{label}</TabsTrigger>)}
      </TabsList>
      {templateScopes.map(({key}) => <TabsContent key={key} value={key} className="nr-template-list">
        {scope === key && <>
          {templates.isPending ? <LoadingRows label="템플릿을 불러오는 중이에요." /> :
            <QueryError error={templates.error} retry={() => void templates.refetch()} />}
          {shown?.length === 0 &&
            <p className="text-sm text-muted">{key === 'archived' ? '보관한 템플릿 없음' : '등록한 템플릿 없음'}</p>}
          {shown?.map(item => <TemplateItem key={item.id} client={client} item={item} editing={editor === item.id}
            edit={button => openEditor(item.id,button)} close={() => requestDiscard(closeEditor)} save={closeEditor} />)}
        </>}
      </TabsContent>)}
    </Tabs>
  </section>
}

export default TemplatesPage
