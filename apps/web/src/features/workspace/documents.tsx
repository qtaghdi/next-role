import { invoke } from '@tauri-apps/api/core'
import { useDraftGuard, useLeaveGuard } from '../../app/leave-guard'
import { desktop } from '../../platform/desktop'
import { Download, Files, FolderOpen, ImageOff, PanelRight, Pencil } from 'lucide-react'
import { Button } from '@oddmash/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@oddmash/ui/tabs'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@oddmash/ui/dialog'
import { useEffect,useLayoutEffect,useMemo,useRef,useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { bucket, detail, documentChange, documents, documentKinds, label, readText, readNullable, rpc, safeUrl, selection,
  useWorkspaceMutation,useWorkspaceQuery } from './data'
import type { DocumentVersion,Detail } from './data'
import { Choice, ConfirmAction, ErrorMessage, Field, FileField, Fold, FormAction, QueryError, SaveForm, StableButtonLabel } from './controls'
import { LoadingRegion, LoadingRows, Placeholder } from './loading'
import { Icon,PageHeading,SectionHeading,useApplicationListSearch,WorkspaceBreadcrumb } from './presentation'

import { LinkPreviewButton,usePreview } from './preview'
import { figmaEmbedUrl,previewUrl } from './preview-url'

type ClientProps = { client: SupabaseClient }
export const fingerprint = async (data: Uint8Array<ArrayBuffer>) => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2,'0'),
).join('')
const download = async (client: SupabaseClient, key: string) => {
  const { data,error } = await client.storage.from(bucket).download(key)
  if (error || !data) throw new Error('첨부 파일을 내려받을 수 없어요.')
  return data
}
export const saveFile = async (blob: Blob, filename: string) => {
  if (desktop) {
    const kind = filename.endsWith('.nrbackup') ? 'backup' : 'pdf'
    await invoke('save_download', await blob.arrayBuffer(), { headers: { 'x-next-role-file-kind':kind } })
    return
  }
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename.replace(/[\\/]/g,'_')
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
const getFile = (form: FormData) => {
  const file = form.get('file')
  if (!(file instanceof File) || !file.size) throw new Error('먼저 파일을 선택하세요.')
  return file
}
const logoTypes = ['image/png','image/jpeg','image/webp']
const logoLimit = 1024 * 1024
const logoTypeHelp = '1 MiB 이하의 PNG·JPEG·WebP만 올릴 수 있어요.'

async function upload(client: SupabaseClient, file: File, purpose: 'pdf'|'logo') {
  const max = purpose === 'pdf' ? 25 * 1024 * 1024 : logoLimit
  const allowed = purpose === 'pdf' ? ['application/pdf'] : logoTypes
  if (file.size > max || !allowed.includes(file.type)) throw new Error(purpose === 'pdf' ? '25 MiB 이하의 PDF만 올릴 수 있어요.' : logoTypeHelp)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const text = new TextDecoder().decode(bytes.slice(0,12))
  const valid = file.type === 'application/pdf' ? text.startsWith('%PDF-')
    : file.type === 'image/png' ? [137,80,78,71,13,10,26,10].every((value,i) => bytes[i]===value)
    : file.type === 'image/jpeg' ? [255,216,255].every((value,i) => bytes[i]===value)
    : text.startsWith('RIFF') && text.slice(8,12) === 'WEBP'
  if (!valid) throw new Error('확장자와 실제 파일 형식이 다르거나 파일이 손상됐어요.')
  const reservation = await documentChange(client,'reserve',{ purpose, filename:file.name, size:file.size, mime:file.type, sha256:await fingerprint(bytes) })
  if (!reservation.storage_key) throw new Error('업로드 경로를 준비할 수 없어요.')
  const { error } = await client.storage.from(bucket).upload(reservation.storage_key,bytes.buffer,{upsert:false,contentType:file.type})
  if (error) throw new Error('파일 업로드에 실패했어요. 다시 시도하세요.')
  return reservation.id
}

export const VersionOpen = ({ client,version }: ClientProps & { version: DocumentVersion }) => {
  const mutation = useWorkspaceMutation(async () => {
    if (version.storage_key) await saveFile(await download(client,version.storage_key), version.filename ?? '제출본.pdf')
  },[])
  const openPreview = usePreview()
  const link = previewUrl(version.external_url)
  const figma = link && figmaEmbedUrl(link)
  const storageKey = version.storage_key
  const filename = version.filename ?? '제출본.pdf'
  return <div className="space-y-1">
    {storageKey && openPreview && <Button size="sm" variant="secondary" onClick={(event) => openPreview({
      kind:'pdf',title:filename,load:() => download(client,storageKey),download:(blob) => saveFile(blob,filename),
    },event.currentTarget)}><Icon icon={PanelRight} />PDF 미리보기</Button>}
    {version.storage_key && <Button size="sm" variant="secondary" disabled={mutation.isPending} onClick={() => mutation.mutate()}><Icon icon={Download} /><StableButtonLabel pending={mutation.isPending} text="PDF 내려받기" pendingText="내려받는 중…" /></Button>}
    {link && <LinkPreviewButton url={link} title={figma ? 'Figma 원본' : '외부 자료'} label={figma ? 'Figma 원본 열기' : '외부 링크 열기'} />}
    {link && <p className="text-sm text-muted">{figma ? 'Figma 원본은 수정하면 미리보기에도 반영돼요. 실제로 낸 파일은 PDF 버전으로 보관하세요.' : '외부 링크 내용은 제출 이후 달라질 수 있어요.'}</p>}
    {version.commit_sha && <p className="break-all text-sm">제출 커밋 <code>{version.commit_sha}</code></p>}
    <ErrorMessage error={mutation.error} />
  </div>
}
const NewVersion = ({ client,documentId }: ClientProps & { documentId: string }) => {
  const file = useWorkspaceMutation(async (form: FormData) => {
    const blobId = await upload(client,getFile(form),'pdf')
    await documentChange(client,'finish_pdf',{ document_id:documentId,blob_id:blobId,label:readNullable(form,'label') })
  },['workspace_documents'])
  const link = useWorkspaceMutation(async (form: FormData) => {
    await documentChange(client,'add_link',{ document_id:documentId,label:readNullable(form,'label'),
      external_url:safeUrl(readText(form,'url')),commit_sha:readNullable(form,'sha') })
  },['workspace_documents'])
  return <div className="flex flex-wrap gap-2">
    <FormAction label="PDF 버전 추가" addIcon success="PDF 버전을 등록했어요.">
      {(onSaved) => <SaveForm pending={file.isPending} error={file.error} text="버전 등록" onSaved={onSaved} onSubmit={file.mutateAsync}>
        <FileField name="file" label="PDF 파일" accept="application/pdf,.pdf" required
          description="PDF 최대 25 MiB. 파일은 비공개로 저장돼요." />
        <Field name="label" label="버전 메모" />
      </SaveForm>}
    </FormAction>
    <FormAction label="Figma·외부 링크 추가" addIcon success="링크 버전을 등록했어요.">
      {(onSaved) => <SaveForm pending={link.isPending} error={link.error} text="버전 등록" onSaved={onSaved} onSubmit={link.mutateAsync}>
        <Field name="url" label="Figma 또는 외부 링크" type="url" required />
        <Field name="sha" label="공개 커밋 SHA (선택)" />
        <Field name="label" label="버전 메모" />
      </SaveForm>}
    </FormAction>
  </div>
}
const PdfAttachment = ({ client, row, onSaved }: ClientProps & { row?: Detail; onSaved: () => void }) => {
  const uploaded = useRef<{ file: File; blobId: string } | null>(null)
  const mutation = useWorkspaceMutation(async (form: FormData) => {
    const file = getFile(form)
    const blobId = uploaded.current?.file === file ? uploaded.current.blobId : await upload(client,file,'pdf')
    uploaded.current = { file, blobId }
    await rpc(client,'workspace_attach_pdf',z.object({ id:z.uuid() }),{ payload:{
      blob_id:blobId, name:readNullable(form,'name') ?? file.name.replace(/\.pdf$/i,'').slice(0,160),
      kind:readText(form,'kind'), ...(row ? {application_id:row.id,revision:row.revision} : {}),
    } })
    uploaded.current = null
  },row ? ['workspace_documents','workspace_detail','workspace_list'] : ['workspace_documents'])
  return <SaveForm pending={mutation.isPending} error={mutation.error} text={row ? 'PDF 첨부' : 'PDF 등록'} onSaved={onSaved} onSubmit={mutation.mutateAsync}>
    <FileField name="file" label="PDF 파일" accept="application/pdf,.pdf" required
      description="PDF 최대 25 MiB. 파일은 비공개로 저장돼요." />
    <Field name="name" label="자료 이름 (선택)" maxLength={160} />
    <Choice name="kind" label="첨부 자료 종류" options={selection(documentKinds)} />
  </SaveForm>
}
const LinkAttachment = ({ client, row, onSaved }: ClientProps & { row?: Detail; onSaved: () => void }) => {
  const request = useRef<{ input: string; id: string } | null>(null)
  const mutation = useWorkspaceMutation(async (form: FormData) => {
    const fields = { name:readText(form,'name'), kind:readText(form,'kind'), external_url:safeUrl(readText(form,'url')) }
    const input = JSON.stringify([fields,row?.id])
    if (request.current?.input !== input) request.current = { input, id:crypto.randomUUID() }
    await rpc(client,'workspace_attach_document_link',z.object({id:z.uuid()}),{payload:{
      ...fields, document_id:request.current.id, ...(row ? {application_id:row.id,revision:row.revision} : {}),
    }})
    request.current = null
  },row ? ['workspace_documents','workspace_detail','workspace_list'] : ['workspace_documents'])
  return <SaveForm pending={mutation.isPending} error={mutation.error} text={row ? '등록하고 공고에 연결' : '링크 등록'} onSaved={onSaved} onSubmit={mutation.mutateAsync}>
    <Field name="url" label="Figma 또는 외부 링크" type="url" required />
    <Field name="name" label="자료 이름" maxLength={160} required />
    <Choice name="kind" label="자료 종류" options={selection(documentKinds)} />
  </SaveForm>
}

const DocumentRegistration = ({ client, row, onSaved }: ClientProps & { row?: Detail; onSaved: () => void }) => {
  const [format,setFormat] = useState('pdf')
  const { requestDiscard } = useLeaveGuard()
  return <Tabs value={format} activationMode="manual" onValueChange={value => {
      if (value !== format) requestDiscard(() => setFormat(value))
    }}>
      <TabsList aria-label="등록 형식">
        <TabsTrigger value="pdf">PDF</TabsTrigger>
        <TabsTrigger value="link">Figma·외부 링크</TabsTrigger>
      </TabsList>
      <TabsContent value="pdf">{format === 'pdf' && <PdfAttachment client={client} row={row} onSaved={onSaved} />}</TabsContent>
      <TabsContent value="link">{format === 'link' && <LinkAttachment client={client} row={row} onSaved={onSaved} />}</TabsContent>
  </Tabs>
}

type LibraryData = z.infer<typeof documents>

const versionTitle = (version: DocumentVersion) =>
  `v${version.version_no}${version.label ? ` · ${version.label}` : ''}`

const LibraryVersion = ({ client,version,submissions,target }: ClientProps & {
  version: DocumentVersion; submissions: LibraryData['submissions']; target?: Detail | null
}) => {
  const linked = submissions.some((entry) => entry.application_id === target?.id)
  const mutation = useWorkspaceMutation(async () => {
    if (!target) return
    await documentChange(client,'link',{application_id:target.id,revision:target.revision,version_id:version.id})
  },['workspace_documents','workspace_detail','workspace_list'])
  return <li className="nr-version-item">
    <div className="min-w-0">
      <h4 className="m-0 break-words text-sm font-medium">{versionTitle(version)}</h4>
      {version.filename && <p className="break-words text-sm text-muted">{version.filename}</p>}
      <VersionOpen client={client} version={version} />
    </div>
    {target && (linked ? <p className="text-sm text-muted">이 공고에 연결됨</p> : !version.source_markdown &&
      <Button size="sm" variant="secondary" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
        <StableButtonLabel pending={mutation.isPending} text="이 공고에 연결" pendingText="연결 중…" />
      </Button>)}
    <div className="nr-version-links text-sm text-muted">
      {submissions.length > 0 && <>
        <p>연결된 공고</p>
        <ul className="list-none space-y-1 p-0">{submissions.map((entry) => <li key={entry.application_id}>
          {entry.application_id === target?.id ? target.company_name :
            <Link className="underline" to={`/applications/${entry.application_id}`}>{entry.company_name}{entry.title && ` · ${entry.title}`}</Link>}
        </li>)}</ul>
      </>}
      <ErrorMessage error={mutation.error} />
      <span role="status" className="sr-only">{linked && mutation.isSuccess ? '공고에 제출본을 연결했어요.' : ''}</span>
    </div>
  </li>
}

const indexLibrary = (data: LibraryData) => {
  const versionsByDocument = new Map<string,DocumentVersion[]>()
  const submissionsByVersion = new Map<string,LibraryData['submissions']>()
  const templates = new Set<string>()
  for (const version of data.versions) {
    if (version.source_markdown) templates.add(version.document_id)
    const versions = versionsByDocument.get(version.document_id) ?? []
    versions.push(version)
    versionsByDocument.set(version.document_id,versions)
  }
  for (const submission of data.submissions) {
    const linked = submissionsByVersion.get(submission.version_id) ?? []
    linked.push(submission)
    submissionsByVersion.set(submission.version_id,linked)
  }
  const records = data.documents.filter(doc => !templates.has(doc.id)).map(doc => {
    const kind = label(documentKinds,doc.kind)
    const versions = versionsByDocument.get(doc.id) ?? []
    versions.sort((a,b) => b.version_no - a.version_no)
    const searchTerms = [doc.name,kind,...versions.flatMap(version => [version.filename,version.label])]
      .map(value => value?.toLocaleLowerCase() ?? '')
    return { doc,kind,searchTerms,versions }
  })
  return {records,submissionsByVersion}
}

const LoadingDocuments = ({label,count = 2}: {label: string; count?: number}) =>
  <LoadingRegion label={label}>
    {Array.from({length:count},(_,index) => <div className="nr-library-document" key={index}>
      <Placeholder className="h-5 w-44 max-w-full" />
      <Placeholder className="h-4 w-28" />
      <Placeholder className="h-8 w-28" />
    </div>)}
  </LoadingRegion>

export const DocumentsPage = ({ client }: ClientProps) => {
  const [params] = useSearchParams()
  const applicationId = params.get('application')
  const parsed = z.uuid().safeParse(applicationId)
  const listSearch = useApplicationListSearch()
  const heading = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (applicationId) {
      heading.current?.focus({preventScroll:true})
      heading.current?.scrollIntoView({block:'start'})
    }
  },[applicationId])
  const context = useWorkspaceQuery(client,'workspace_detail',detail.nullable(),{target_id:parsed.data},{enabled:parsed.success})
  const query = useWorkspaceQuery(client,'workspace_documents',documents)
  const [search,setSearch] = useState('')
  const data = query.data
  const library = useMemo(() => data && indexLibrary(data),[data])
  const term = search.trim().toLocaleLowerCase()
  const matched = library?.records.filter(({searchTerms}) => !term || searchTerms.some(value => value.includes(term)))
  return <section className={parsed.success ? 'nr-document-page' : 'nr-document-page nr-workspace-page'}>
    <div ref={heading} tabIndex={-1} className="grid gap-2">
      {parsed.success && <WorkspaceBreadcrumb current="제출 자료" parents={[
        {label:'공고',to:{pathname:'/applications',search:listSearch}},
        {label:context.data?.company_name ?? '공고 상세',
          to:`/applications/${parsed.data}`,state:{listSearch,returnToSubmission:true}},
      ]} />}
      <PageHeading title="제출 자료" description={parsed.success ? '보관함에서 실제로 낸 버전을 선택하세요.' : '이력서와 포트폴리오 버전을 보관하고, 실제로 낸 버전을 공고에 연결해요.'}
        action={!parsed.success && <Link className="nr-secondary-link" to="/templates">템플릿 관리</Link>} />
    </div>
    {applicationId && <section className="nr-reading-section" aria-label="연결할 공고">
      {context.data ? <p className="font-medium">연결할 공고 · {context.data.company_name}{context.data.title && ` · ${context.data.title}`}</p> : parsed.success && context.isPending ? <LoadingRows label="연결할 공고를 불러오는 중이에요." count={1} /> :
        context.error ? <QueryError error={context.error} retry={() => void context.refetch()} /> :
          <div className="grid justify-items-start gap-2">
            <p>연결할 공고를 찾을 수 없어요.</p>
            <Link className="nr-secondary-link" to="/documents">제출 자료 보관함</Link>
          </div>}
    </section>}
    <section className="nr-reading-section" aria-label="보관한 자료">
      <SectionHeading title="보관한 자료" icon={FolderOpen} action={(!parsed.success || context.data) &&
        <FormAction key={context.data?.id ?? 'library'} label={context.data ? '새 자료 등록하고 연결' : '자료 추가'} addIcon
          success={context.data ? '자료를 등록하고 공고에 연결했어요.' : '자료를 등록했어요.'}>
          {(onSaved) => <DocumentRegistration client={client} row={context.data ?? undefined} onSaved={onSaved} />}
        </FormAction>} />
      {library && library.records.length > 0 && <div className="max-w-sm">
        <Field name="document-search" label="자료 검색" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>}
      {query.isPending ? <LoadingDocuments label="등록한 자료를 불러오는 중이에요." /> :
        <QueryError error={query.error} retry={() => void query.refetch()} />}
      {matched?.length === 0 && <p className="text-sm text-muted">{term ? '검색 결과 없음' : '등록한 자료 없음'}</p>}
      {matched?.map(({doc,kind,versions}) => {
        const [latest,...older] = versions
        const renderVersion = (version: DocumentVersion) => <LibraryVersion key={version.id} client={client} version={version}
          submissions={library?.submissionsByVersion.get(version.id) ?? []} target={context.data} />
        return <article key={doc.id} className="nr-library-document" aria-label={doc.name}>
          <header className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className="min-w-0 break-words font-semibold">{doc.name}</h3>
            <span className="text-xs text-muted">{kind} · {versions.length}개 버전</span>
          </header>
          <NewVersion client={client} documentId={doc.id} />
          {latest ? <ul className="nr-version-list">{renderVersion(latest)}</ul> : <p className="text-sm text-muted">등록한 버전 없음</p>}
          {older.length > 0 && <Fold title={`이전 버전 · ${older.length}개`}>
            <ul className="nr-version-list">{older.map(renderVersion)}</ul>
          </Fold>}
        </article>
      })}
    </section>
  </section>
}

export const SubmissionPanel = ({ client,row,readOnly }: ClientProps & { row: Detail; readOnly: boolean }) => {
  const listSearch = useApplicationListSearch()
  const query = useWorkspaceQuery(client,'workspace_documents',documents)
  const data = query.data
  const attached = new Set(data?.submissions.filter((x) => x.application_id === row.id).map((x) => x.version_id))
  const mutate = useWorkspaceMutation(({ operation,versionId }: { operation: 'link'|'unlink'; versionId: string }) =>
    documentChange(client,operation,{application_id:row.id,revision:row.revision,version_id:versionId}),['workspace_documents','workspace_detail','workspace_list'])
  const describe = (version: DocumentVersion) => `${data?.documents.find((d) => d.id===version.document_id)?.name ?? '자료'} · ${versionTitle(version)}`
  const available = data?.versions.filter((entry) => !entry.source_markdown && !attached.has(entry.id)) ?? []
  return <section id="application-submission" tabIndex={-1} className="nr-reading-section" aria-label="제출 자료">
    <SectionHeading title="제출 자료" icon={Files} action={!readOnly &&
      <div className="flex flex-wrap items-center gap-2">
        <FormAction label="새 PDF 첨부" addIcon success="공고에 PDF를 첨부했어요.">
          {(onSaved) => <PdfAttachment client={client} row={row} onSaved={onSaved} />}
        </FormAction>
        {data && <FormAction label="기존 자료 연결" success="제출본을 연결했어요.">
          {(onSaved) => available.length > 0 ? <SaveForm pending={mutate.isPending} error={mutate.error} text="제출본 연결" onSaved={onSaved}
            onSubmit={(form) => mutate.mutateAsync({operation:'link',versionId:readText(form,'version')})}>
            <Choice name="version" label="기존 자료 버전" options={available.map((v) => [v.id,describe(v)])} />
          </SaveForm> : <p className="text-sm text-muted">연결할 자료가 없어요.</p>}
        </FormAction>}
        <Link to={`/documents?application=${row.id}`} state={{listSearch}} className="nr-secondary-link">
          <Icon icon={FolderOpen} />제출 자료 관리
        </Link>
      </div>} />
    {query.isPending ? <LoadingDocuments label="연결한 제출본을 불러오는 중이에요." count={1} /> :
      <QueryError error={query.error} retry={() => void query.refetch()} />}
    {query.isSuccess && !attached.size && <p>연결한 제출본이 없어요.</p>}
    {data?.versions.filter((entry) => attached.has(entry.id)).map((entry) => <div key={entry.id} className="nr-library-document">
      <p className="break-words font-medium">{describe(entry)}</p>
      {entry.filename && <p className="break-words text-sm text-muted">{entry.filename}</p>}
      <VersionOpen client={client} version={entry} />
      {!readOnly && <ConfirmAction label="연결 해제" title="제출본 연결을 해제할까요?"
        detail={`${describe(entry)} · 자료는 보관함에 남아요.`} confirmLabel="연결 해제"
        disabled={mutate.isPending} onConfirm={() => mutate.mutate({operation:'unlink',versionId:entry.id})} />}
    </div>)}
    {readOnly && <p className="text-sm text-muted">편집을 마치면 첨부할 수 있어요.</p>}
    {mutate.variables?.operation === 'unlink' && <ErrorMessage error={mutate.error} />}
  </section>
}
type LogoChange = { kind: 'replace'; file: File } | { kind: 'remove' }
type LogoImage = { key: string; url: string } | { key: string; error: Error }
type LogoPreview = { file: File; url: string } | { file: File; error: Error }

const useFilePreview = (file: File | null) => {
  const [preview,setPreview] = useState<LogoPreview | null>(null)
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const image = new Image()
    let active = true
    image.src = url
    void image.decode().then(() => {
      if (active) setPreview({file,url})
    }).catch(() => {
      if (active) setPreview({file,error:new Error('이미지를 읽을 수 없어요. 다른 파일을 선택하세요.')})
    })
    return () => {
      active = false
      URL.revokeObjectURL(url)
    }
  },[file])
  return preview?.file === file ? preview : null
}

const LogoArtwork = ({ src, fallback = '로고 없음' }: { src?: string; fallback?: string }) => {
  const [failedSrc,setFailedSrc] = useState<string>()
  return src && src !== failedSrc
    ? <img className="nr-company-logo-image" src={src} alt="" onError={() => setFailedSrc(src)} />
    : <span className="nr-company-logo-empty"><Icon icon={ImageOff} />{src ? '표시 안 됨' : fallback}</span>
}

export const CompanyLogo = ({ client,row }: ClientProps & { row: Pick<Detail,'id'|'revision'|'company_name'> }) => {
  const query = useWorkspaceQuery(client,'workspace_logo',z.string().nullable(),{target_id:row.id})
  const [image,setImage] = useState<LogoImage | null>(null)
  const [open,setOpen] = useState(false)
  const [change,setChange] = useState<LogoChange | null>(null)
  useDraftGuard(change !== null)
  const [fileError,setFileError] = useState<Error | null>(null)
  const [notice,setNotice] = useState('')
  const preview = useFilePreview(change?.kind === 'replace' ? change.file : null)
  const stagedUrl = preview && 'url' in preview ? preview.url : undefined
  const previewError = preview && 'error' in preview ? preview.error : null
  const canSave = change?.kind === 'remove' || Boolean(stagedUrl)
  useEffect(() => {
    const key = query.data
    if (!key) return
    let active = true
    let url: string | undefined
    void download(client,key).then((blob) => {
      if (!active) return
      if (!logoTypes.includes(blob.type)) throw new Error('저장된 로고를 이미지로 표시할 수 없어요.')
      url = URL.createObjectURL(blob)
      setImage({key,url})
    }).catch(() => {
      if (active) setImage({key,error:new Error('저장된 로고를 불러오지 못했어요.')})
    })
    return () => { active=false; if (url) URL.revokeObjectURL(url) }
  },[client,query.data])
  const mutation = useWorkspaceMutation(async (next: LogoChange) => {
    const blobId = next.kind === 'replace' ? await upload(client,next.file,'logo') : null
    await documentChange(client,next.kind === 'replace' ? 'finish_logo' : 'remove_logo',{
      application_id:row.id,revision:row.revision,blob_id:blobId,
    })
  },['workspace_logo','workspace_detail','workspace_list'])
  const current = image?.key === query.data ? image : null
  const currentUrl = current && 'url' in current ? current.url : undefined
  const imageError = current && 'error' in current ? current.error : null
  const loading = query.isPending || Boolean(query.data && !current)
  const fallback = query.error || imageError ? '표시 안 됨' : loading ? '불러오는 중' : '로고 없음'
  return <>
    <Dialog open={open} onOpenChange={(next) => {
      if (mutation.isPending) return
      setChange(null)
      setFileError(null)
      setNotice('')
      mutation.reset()
      setOpen(next)
    }}>
      <DialogTrigger asChild>
        <Button variant="ghost" aria-label="회사 로고 편집" className="nr-company-logo" data-om-motion="none">
          {loading && !query.error ? <Placeholder className="size-8" /> : <LogoArtwork src={currentUrl} fallback={fallback} />}
          <span className="nr-company-logo-edit" aria-hidden="true"><Icon icon={Pencil} /></span>
        </Button>
      </DialogTrigger>
      <DialogContent className="space-y-4">
        <div className="space-y-1">
          <DialogTitle>회사 로고</DialogTitle>
          <DialogDescription className="text-sm text-muted">같은 회사의 다른 공고에도 적용돼요.</DialogDescription>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          <div className="nr-company-logo-preview" role="img" aria-label="회사 로고 미리보기">
            <LogoArtwork src={change?.kind === 'remove' ? undefined : stagedUrl ?? currentUrl} fallback={change?.kind === 'remove' ? '로고 없음' : fallback} />
          </div>
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{row.company_name}</p>
            <p className="nr-logo-state text-xs text-muted">
              {change?.kind === 'remove' && '저장하면 등록된 로고가 없어져요.'}
              {change?.kind === 'replace' && (stagedUrl ? '선택한 이미지 미리보기' : !previewError && '미리보기 불러오는 중')}
              {!change && (currentUrl ? '현재 로고' : fallback)}
            </p>
          </div>
        </div>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault()
          if (!change || !canSave || mutation.isPending) return
          mutation.mutate(change,{onSuccess:() => {
            setNotice(change.kind === 'replace' ? '회사 로고를 저장했어요.' : '회사 로고를 제거했어요.')
            setChange(null)
            setFileError(null)
            setOpen(false)
          }})
        }}>
          <FileField name="file" label="이미지 파일" accept={logoTypes.join(',')} disabled={mutation.isPending}
            description="PNG·JPEG·WebP, 최대 1 MiB" reserveErrorSpace error={(fileError ?? previewError)?.message}
            onFileChange={(file) => {
              mutation.reset()
              if (!file || !file.size || file.size > logoLimit || !logoTypes.includes(file.type)) {
                setFileError(file ? new Error(logoTypeHelp) : null)
                setChange((current) => file || current?.kind !== 'remove' ? null : current)
                return
              }
              setFileError(null)
              setChange({kind:'replace',file})
            }} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {query.data ? <Button variant="ghost" disabled={mutation.isPending} onClick={(event) => {
              event.currentTarget.form?.reset()
              setFileError(null)
              mutation.reset()
              setChange(change?.kind === 'remove' ? null : {kind:'remove'})
            }}><StableButtonLabel pending={change?.kind === 'remove'} text="로고 제거" pendingText="제거 취소" /></Button> : <span />}
            <div className="flex flex-wrap gap-2">
              <DialogClose asChild><Button variant="danger" disabled={mutation.isPending}>취소</Button></DialogClose>
              <Button type="submit" disabled={!canSave || mutation.isPending}><StableButtonLabel pending={mutation.isPending} text="변경 저장" /></Button>
            </div>
          </div>
          <ErrorMessage error={mutation.error ?? query.error ?? imageError} />
        </form>
      </DialogContent>
    </Dialog>
    <span role="status" className="sr-only">{notice}</span>
  </>
}
export const fileForExport = download
export const filenameForExport = saveFile
export const logoForExport = (client: SupabaseClient, applicationId: string) =>
  rpc(client,'workspace_logo',z.string().nullable(),{target_id:applicationId})
