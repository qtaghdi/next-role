import { invoke } from '@tauri-apps/api/core'
import { desktop } from '../../platform/desktop'
import { Download, ExternalLink, Files, FolderOpen } from 'lucide-react'
import { Button } from '@oddmash/ui/button'
import { useEffect,useState } from 'react'
import { Link } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { bucket, documentChange, documents, documentKinds, label, readText, readNullable, rpc, safeUrl, selection,
  useWorkspaceMutation,useWorkspaceQuery } from './data'
import type { DocumentVersion,Detail } from './data'
import { Choice, ErrorMessage, Field, Fold, QueryMessage, SaveForm } from './controls'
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
async function upload(client: SupabaseClient, file: File, purpose: 'pdf'|'logo') {
  const max = (purpose === 'pdf' ? 25 : 1) * 1024 * 1024
  const allowed = purpose === 'pdf' ? ['application/pdf'] : ['image/png','image/jpeg','image/webp']
  if (file.size > max || !allowed.includes(file.type)) throw new Error(purpose === 'pdf' ? '25 MiB 이하의 PDF만 올릴 수 있어요.' : '1 MiB 이하의 PNG·JPEG·WebP만 올릴 수 있어요.')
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
    {version.storage_key && <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}><Icon icon={Download} />PDF 내려받기</Button>}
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
  return <div className="space-y-3">
    <Fold title="PDF 버전 추가"><SaveForm pending={file.isPending} error={file.error} text="버전 등록" onSubmit={(form) => file.mutate(form)}>
      <Field name="file" label="PDF 파일" type="file" accept="application/pdf,.pdf" required /><Field name="label" label="버전 메모" />
    </SaveForm></Fold>
    <Fold title="링크 버전 추가"><SaveForm pending={link.isPending} error={link.error} text="버전 등록" onSubmit={(form) => link.mutate(form)}>
      <Field name="url" label="포트폴리오 링크" type="url" required /><Field name="sha" label="공개 커밋 SHA (선택)" />
      <Field name="label" label="버전 메모" />
    </SaveForm></Fold>
  </div>
}
export const DocumentsPage = ({ client }: ClientProps) => {
  const query = useWorkspaceQuery(client,'workspace_documents',documents)
  const mutation = useWorkspaceMutation((form: FormData) => documentChange(client,'create_document',{name:readText(form,'name'),kind:readText(form,'kind')}))
  return <section className="space-y-6">
    <PageHeading title="제출 자료" description="이력서와 포트폴리오를 버전별로 관리하고 공고에 연결하세요." />
    <Fold title="자료 추가"><SaveForm pending={mutation.isPending} error={mutation.error} text="자료 등록" onSubmit={(form) => mutation.mutate(form)}>
      <Field name="name" label="자료 이름" required maxLength={160} />
      <Choice name="kind" label="자료 종류" options={selection(documentKinds)} />
    </SaveForm></Fold>
    <QueryMessage pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {query.isSuccess && !query.data.documents.length && <p>아직 등록한 자료가 없어요.</p>}
    {query.data?.documents.map((doc) => <article key={doc.id} className="nr-panel space-y-4 p-4 sm:p-5">
      <SectionHeading title={doc.name} icon={FolderOpen} action={<span className="rounded-md bg-soft px-2 py-0.5 text-xs text-muted">{label(documentKinds,doc.kind)}</span>} />
      <NewVersion client={client} documentId={doc.id} />
      {query.data?.versions.filter((v) => v.document_id===doc.id).map((version) => {
        const linked = query.data.submissions.filter((entry) => entry.version_id === version.id)
        return <section key={version.id} className="space-y-2 border-t border-line pt-3">
          <h3 className="font-medium">v{version.version_no}{version.label ? ` · ${version.label}` : ''}</h3>
          <VersionOpen client={client} version={version} />
          {linked.length > 0 && <ul className="list-none space-y-1 p-0 text-sm">{linked.map((link) => <li key={link.application_id}>
            <Link className="underline" to={`/applications/${link.application_id}`}>{link.company_name}{link.title && ` · ${link.title}`}</Link>
          </li>)}</ul>}
        </section>
      })}
    </article>)}
  </section>
}
export const SubmissionPanel = ({ client,row }: ClientProps & { row: Detail }) => {
  const query = useWorkspaceQuery(client,'workspace_documents',documents)
  const data = query.data
  const attached = new Set(data?.submissions.filter((x) => x.application_id === row.id).map((x) => x.version_id))
  const mutate = useWorkspaceMutation(({ operation,versionId }: { operation: 'link'|'unlink'; versionId: string }) =>
    documentChange(client,operation,{application_id:row.id,revision:row.revision,version_id:versionId}))
  const describe = (version: DocumentVersion) => `${data?.documents.find((d) => d.id===version.document_id)?.name ?? '자료'} · v${version.version_no}${version.label ? ` · ${version.label}` : ''}`
  const available = data?.versions.filter((entry) => !attached.has(entry.id)) ?? []
  return <section className="nr-panel space-y-4 p-4 sm:p-5">
    <SectionHeading title="제출 자료" icon={Files} />
    <QueryMessage pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {!attached.size && <p>연결한 제출본이 없어요.</p>}
    {data?.versions.filter((entry) => attached.has(entry.id)).map((entry) => <div key={entry.id} className="space-y-2">
      <p>{describe(entry)}</p><VersionOpen client={client} version={entry} />
      <Button disabled={mutate.isPending} onClick={() => mutate.mutate({operation:'unlink',versionId:entry.id})}>연결 해제</Button>
    </div>)}
    {available.length > 0 && <SaveForm pending={mutate.isPending} text="제출본 연결" onSubmit={(form) => mutate.mutate({operation:'link',versionId:readText(form,'version')})}>
      <Choice name="version" label="기존 자료 버전" options={available.map((v) => [v.id,describe(v)])} />
    </SaveForm>}
    <ErrorMessage error={mutate.error} />
    <Link to="/documents" className="underline">새 버전 등록</Link>
  </section>
}
export const CompanyLogo = ({ client,row,editable = true }: ClientProps & { row: Pick<Detail,'id'|'revision'|'company_name'>; editable?: boolean }) => {
  const query = useWorkspaceQuery(client,'workspace_logo',z.string().nullable(),{target_id:row.id})
  const [preview,setPreview] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    let url: string | null = null
    if (!query.data) { setPreview(null); return }
    void download(client,query.data).then((blob) => {
      if (!active || !['image/png','image/jpeg','image/webp'].includes(blob.type)) return
      url = URL.createObjectURL(blob)
      setPreview(url)
    }).catch(() => { if (active) setPreview(null) })
    return () => { active=false; if (url) URL.revokeObjectURL(url) }
  },[client,query.data])
  const mutation = useWorkspaceMutation(async (form: FormData | null) => {
    const id = form ? await upload(client,getFile(form),'logo') : null
    await documentChange(client,id ? 'finish_logo' : 'remove_logo',{ application_id:row.id,revision:row.revision,blob_id:id })
  })
  return <div className="flex flex-wrap items-center gap-3">
    {preview ? <img src={preview} alt="" className="size-10 rounded object-cover" /> : <span aria-hidden="true" className="grid size-10 place-items-center rounded border border-neutral-500/30">{Array.from(row.company_name)[0]}</span>}
    {editable && <Fold title="로고 수정"><SaveForm pending={mutation.isPending} error={mutation.error} text="로고 저장" onSubmit={(form) => mutation.mutate(form)}
      after={query.data && <Button onClick={() => mutation.mutate(null)}>로고 제거</Button>}>
      <Field name="file" label="회사 로고 파일" type="file" accept="image/png,image/jpeg,image/webp" required />
    </SaveForm></Fold>}
  </div>
}
export const fileForExport = download
export const filenameForExport = saveFile
export const logoForExport = (client: SupabaseClient, applicationId: string) =>
  rpc(client,'workspace_logo',z.string().nullable(),{target_id:applicationId})
