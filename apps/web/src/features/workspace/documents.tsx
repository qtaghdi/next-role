import { invoke } from '@tauri-apps/api/core'
import { useDraftGuard } from '../../app/leave-guard'
import { desktop } from '../../platform/desktop'
import { Download, ExternalLink, Files, FolderOpen, ImageOff, Pencil } from 'lucide-react'
import { Button } from '@oddmash/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@oddmash/ui/dialog'
import { useEffect,useId,useRef,useState } from 'react'
import { Link } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { bucket, documentChange, documents, documentKinds, label, readText, readNullable, rpc, safeUrl, selection,
  useWorkspaceMutation,useWorkspaceQuery } from './data'
import type { DocumentVersion,Detail } from './data'
import { Choice, ConfirmAction, ErrorMessage, Field, Fold, QueryError, SaveForm, StableButtonLabel } from './controls'
import { LoadingRows, Placeholder } from './loading'
import { Icon,PageHeading,SectionHeading } from './presentation'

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
  })
  const link = version.external_url && /^https?:\/\//i.test(version.external_url) ? version.external_url : null
  return <div className="space-y-1">
    {version.source_markdown && <Fold title="Notion 원문 보기">
      <pre className="whitespace-pre-wrap break-words font-sans text-sm">{version.source_markdown}</pre>
    </Fold>}
    {version.storage_key && <Button size="sm" variant="secondary" disabled={mutation.isPending} onClick={() => mutation.mutate()}><Icon icon={Download} /><StableButtonLabel pending={mutation.isPending} text="PDF 내려받기" pendingText="내려받는 중…" /></Button>}
    {link && <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-accent no-underline hover:underline"><Icon icon={ExternalLink} />외부 링크 열기</a>}
    {link && <p className="text-sm opacity-75">외부 링크 내용은 제출 이후 달라질 수 있어요.</p>}
    {version.commit_sha && <p className="break-all text-sm">제출 커밋 <code>{version.commit_sha}</code></p>}
    <ErrorMessage error={mutation.error} />
  </div>
}
const NewVersion = ({ client,documentId }: ClientProps & { documentId: string }) => {
  const file = useWorkspaceMutation(async (form: FormData) => {
    const blobId = await upload(client,getFile(form),'pdf')
    await documentChange(client,'finish_pdf',{ document_id:documentId,blob_id:blobId,label:readNullable(form,'label') })
  })
  const link = useWorkspaceMutation(async (form: FormData) => {
    await documentChange(client,'add_link',{ document_id:documentId,label:readNullable(form,'label'),
      external_url:safeUrl(readText(form,'url')),commit_sha:readNullable(form,'sha') })
  })
  return <div className="max-w-sm space-y-1">
    <Fold title="PDF 버전 추가"><SaveForm pending={file.isPending} error={file.error} text="버전 등록" onSubmit={(form) => file.mutateAsync(form)}>
      <Field name="file" label="PDF 파일" type="file" accept="application/pdf,.pdf" required /><Field name="label" label="버전 메모" />
    </SaveForm></Fold>
    <Fold title="링크 버전 추가"><SaveForm pending={link.isPending} error={link.error} text="버전 등록" onSubmit={(form) => link.mutateAsync(form)}>
      <Field name="url" label="포트폴리오 링크" type="url" required /><Field name="sha" label="공개 커밋 SHA (선택)" />
      <Field name="label" label="버전 메모" />
    </SaveForm></Fold>
  </div>
}
const PdfAttachment = ({ client, row }: ClientProps & { row?: Detail }) => {
  const uploaded = useRef<{ file: File; blobId: string } | null>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const mutation = useWorkspaceMutation(async (form: FormData) => {
    const file = getFile(form)
    const blobId = uploaded.current?.file === file ? uploaded.current.blobId : await upload(client,file,'pdf')
    uploaded.current = { file, blobId }
    await rpc(client,'workspace_attach_pdf',z.object({ id:z.uuid() }),{ payload:{
      blob_id:blobId, name:readNullable(form,'name') ?? file.name.replace(/\.pdf$/i,'').slice(0,160),
      kind:readText(form,'kind'), ...(row ? {application_id:row.id,revision:row.revision} : {}),
    } })
    uploaded.current = null
    formRef.current?.querySelector('form')?.reset()
  })
  return <div ref={formRef} className="max-w-sm space-y-2">
    <SaveForm pending={mutation.isPending} error={mutation.error} text={row ? 'PDF 첨부' : 'PDF 등록'} onSubmit={form => mutation.mutateAsync(form)}>
      <Field name="file" label="PDF 파일" type="file" accept="application/pdf,.pdf" required />
      <p className="text-xs text-muted">PDF 최대 25 MiB. 파일은 비공개로 저장돼요.</p>
      <Field name="name" label="자료 이름 (선택)" maxLength={160} />
      <Choice name="kind" label="첨부 자료 종류" options={selection(documentKinds)} />
    </SaveForm>
    {mutation.isSuccess && <p role="status">{row ? '공고에 PDF를 첨부했어요.' : 'PDF를 등록했어요.'}</p>}
  </div>
}
export const DocumentsPage = ({ client }: ClientProps) => {
  const query = useWorkspaceQuery(client,'workspace_documents',documents)
  const mutation = useWorkspaceMutation((form: FormData) => documentChange(client,'create_document',{name:readText(form,'name'),kind:readText(form,'kind')}))
  return <section className="nr-document-page">
    <PageHeading title="제출 자료" />
    <section className="nr-reading-section">
      <SectionHeading title="파일 첨부" icon={Files} />
      <PdfAttachment client={client} />
    </section>
    {query.isPending ? <LoadingRows label="등록한 자료를 불러오는 중이에요." />
      : <QueryError error={query.error} retry={() => void query.refetch()} />}
    {query.isSuccess && !query.data.documents.length && <p>아직 등록한 자료가 없어요.</p>}
    {query.data?.documents.map((doc) => {
      const versions = query.data.versions.filter((version) => version.document_id === doc.id)
      return <article key={doc.id} className="nr-reading-section">
        <SectionHeading title={doc.name} icon={FolderOpen} action={<span className="text-xs text-muted">{label(documentKinds,doc.kind)}</span>} />
        <div className="nr-document-group">
          {versions.length > 0 ? <ul className="nr-version-list">{versions.map((version) => {
            const linked = query.data.submissions.filter((entry) => entry.version_id === version.id)
            return <li key={version.id} className="nr-version-item">
              <h3 className="break-words text-sm font-medium">v{version.version_no}{version.label ? ` · ${version.label}` : ''}</h3>
              <VersionOpen client={client} version={version} />
              {linked.length > 0 && <ul className="nr-version-links list-none space-y-1 p-0 text-xs text-muted">{linked.map((link) => <li key={link.application_id}>
                <Link className="underline" to={`/applications/${link.application_id}`}>{link.company_name}{link.title && ` · ${link.title}`}</Link>
              </li>)}</ul>}
            </li>
          })}</ul> : <p className="text-sm text-muted">등록한 버전이 없어요.</p>}
          {!versions.some((version) => version.source_markdown) && <NewVersion client={client} documentId={doc.id} />}
        </div>
      </article>
    })}
    <div className="max-w-sm"><Fold title="자료 추가"><SaveForm pending={mutation.isPending} error={mutation.error} text="자료 등록" onSubmit={(form) => mutation.mutateAsync(form)}>
      <Field name="name" label="자료 이름" required maxLength={160} />
      <Choice name="kind" label="자료 종류" options={selection(documentKinds)} />
    </SaveForm></Fold></div>
  </section>
}
export const SubmissionPanel = ({ client,row }: ClientProps & { row: Detail }) => {
  const query = useWorkspaceQuery(client,'workspace_documents',documents)
  const data = query.data
  const attached = new Set(data?.submissions.filter((x) => x.application_id === row.id).map((x) => x.version_id))
  const mutate = useWorkspaceMutation(({ operation,versionId }: { operation: 'link'|'unlink'; versionId: string }) =>
    documentChange(client,operation,{application_id:row.id,revision:row.revision,version_id:versionId}))
  const describe = (version: DocumentVersion) => `${data?.documents.find((d) => d.id===version.document_id)?.name ?? '자료'} · v${version.version_no}${version.label ? ` · ${version.label}` : ''}`
  const available = data?.versions.filter((entry) => !entry.source_markdown && !attached.has(entry.id)) ?? []
  return <section className="nr-reading-section">
    <SectionHeading title="제출 자료" icon={Files} />
    {query.isPending ? <LoadingRows label="연결한 제출본을 불러오는 중이에요." count={1} />
      : <QueryError error={query.error} retry={() => void query.refetch()} />}
    {query.isSuccess && !attached.size && <p>연결한 제출본이 없어요.</p>}
    {data?.versions.filter((entry) => attached.has(entry.id)).map((entry) => <div key={entry.id} className="space-y-2">
      <p>{describe(entry)}</p><VersionOpen client={client} version={entry} />
      <ConfirmAction label="연결 해제" title="제출본 연결을 해제할까요?" detail={describe(entry)} confirmLabel="연결 해제"
        disabled={mutate.isPending} onConfirm={() => mutate.mutate({operation:'unlink',versionId:entry.id})} />
    </div>)}
    {available.length > 0 && <SaveForm pending={mutate.isPending} text="제출본 연결" onSubmit={(form) => mutate.mutateAsync({operation:'link',versionId:readText(form,'version')})}>
      <Choice name="version" label="기존 자료 버전" options={available.map((v) => [v.id,describe(v)])} />
    </SaveForm>}
    <ErrorMessage error={mutate.error} />
    <Fold title="새 PDF 첨부"><PdfAttachment client={client} row={row} /></Fold>
    <Link to="/documents" className="underline">제출 자료 모아보기</Link>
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
  const fileHelpId = useId()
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
  })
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
          <Field name="file" label="이미지 파일" type="file" accept={logoTypes.join(',')} disabled={mutation.isPending}
            aria-describedby={fileHelpId} aria-invalid={Boolean(fileError)} onChange={(event) => {
              mutation.reset()
              const file = event.target.files?.[0]
              if (!file || !file.size || file.size > logoLimit || !logoTypes.includes(file.type)) {
                setFileError(file ? new Error(logoTypeHelp) : null)
                setChange(null)
                event.target.value = ''
                return
              }
              setFileError(null)
              setChange({kind:'replace',file})
            }} />
          <p id={fileHelpId} className="text-xs text-muted">PNG·JPEG·WebP, 최대 1 MiB</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {query.data ? <Button variant="ghost" disabled={mutation.isPending} onClick={(event) => {
              event.currentTarget.form?.reset()
              setFileError(null)
              mutation.reset()
              setChange(change?.kind === 'remove' ? null : {kind:'remove'})
            }}><StableButtonLabel pending={change?.kind === 'remove'} text="로고 제거" pendingText="제거 취소" /></Button> : <span />}
            <div className="flex flex-wrap gap-2">
              <DialogClose asChild><Button variant="secondary" disabled={mutation.isPending}>취소</Button></DialogClose>
              <Button type="submit" disabled={!canSave || mutation.isPending}><StableButtonLabel pending={mutation.isPending} text="변경 저장" /></Button>
            </div>
          </div>
          <ErrorMessage error={fileError ?? previewError ?? mutation.error ?? query.error ?? imageError} />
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
