import { Client, iteratePaginatedAPI } from '@notionhq/client'
import { createHash } from 'node:crypto'
import { readFile,writeFile,stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { restoreHosted, restoreLocal, verifyLocal } from './restore-backup.mjs'

const uuid = (value) => {
  const hex = createHash('sha256').update(value).digest('hex')
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`
}
const kindMap = {
  '서류':'document','사전 통화':'screening_call','코딩 테스트':'coding_test','과제':'assignment','온라인 과제':'assignment',
  '1차 면접':'interview_1','2차 면접':'interview_2','3차+ 면접':'interview_3_plus','3차 이상 면접':'interview_3_plus',
  '최종 면접':'final_interview','처우 협의':'offer_discussion','기타':'other',
}
const formatMap = {'화상':'video','대면':'onsite','전화':'phone','온라인 시험·과제':'online','미정':'unknown'}
const instant = (value) => new Date(value).toISOString()
const rich = (value) => Array.isArray(value) ? value.map((part) => part.plain_text ?? part.text?.content ?? '').join('') : ''
const value = (page,name) => {
  const property = page.properties?.[name]
  if (!property) return null
  const data = property[property.type]
  if (property.type==='title' || property.type==='rich_text') return rich(data).trim() || null
  if (property.type==='status' || property.type==='select') return data?.name ?? null
  if (property.type==='multi_select') return data.map((x) => x.name)
  return data
}
const normalizedId = (id) => id.replaceAll('-','').toLowerCase()
const configSchema = z.object({
  applications_data_source:z.uuid(), results_data_source:z.uuid(), excluded_pages:z.array(z.uuid()).min(1),
  supporting_pages:z.array(z.uuid()).default([]), assets:z.array(z.object({ page_id:z.uuid(), name:z.string().min(1), path:z.string().min(1) })).default([]),
})
async function list(call,args) {
  const rows = []
  for await (const item of iteratePaginatedAPI(call,args)) rows.push(item)
  return rows
}
async function blocks(api,id,depth=0) {
  if (depth>30) throw new Error('Notion 하위 블록이 너무 깊어요. 해당 페이지를 나눠 주세요.')
  const rows = await list(api.blocks.children.list,{block_id:id})
  const output = []
  for (const block of rows) {
    const data = block[block.type]
    output.push({id:block.id,type:block.type,text:rich(data?.rich_text),checked:data?.checked ?? null})
    if (block.has_children) output.push(...await blocks(api,block.id,depth+1))
  }
  return output
}
const trimProperty = (page) => Object.fromEntries(Object.entries(page.properties ?? {}).map(([key,prop]) => {
  if (prop.type==='files') return [key,{type:'files',files:prop.files.map(({name})=>({name}))}]
  return [key,prop]
}))
export async function extract(config, token) {
  if (!token) throw new Error('읽기 전용 Notion 연결 토큰을 설정하세요.')
  const api = new Client({auth:token,notionVersion:'2026-12-01'})
  const pull = async (data_source_id) => list(api.dataSources.query,{data_source_id})
  const excluded = new Set(config.excluded_pages.map(normalizedId))
  const applications = []
  for (const entry of await pull(config.applications_data_source)) {
    if (!entry.properties || excluded.has(normalizedId(entry.id))) continue
    applications.push({id:entry.id,created_time:entry.created_time,properties:trimProperty(entry),blocks:await blocks(api,entry.id)})
  }
  const results = (await pull(config.results_data_source)).filter((entry)=>entry.properties)
    .map((entry)=>({id:entry.id,created_time:entry.created_time,properties:trimProperty(entry)}))
  const supporting = []
  for (const id of config.supporting_pages) {
    const page=await api.pages.retrieve({page_id:id})
    const title=Object.values(page.properties ?? {}).find((item) => item.type==='title')
    supporting.push({id,title:rich(title?.title),blocks:await blocks(api,id)})
  }
  return {format:1,extracted_at:new Date().toISOString(),applications,results,supporting}
}
export async function prepare(source,config) {
  if (source.format!==1 || !Array.isArray(source.applications) || !Array.isArray(source.results)) throw new Error('지원되지 않는 Notion 스냅샷 형식이에요.')
  const plan = {schema_version:1,exported_at:source.extracted_at,companies:[],applications:[],stages:[],checklist_items:[],
    interview_questions:[],application_outcomes:[],documents:[],blobs:[],document_versions:[],submissions:[]}
  const files = {}; const block = []; const warnings = []; const bySource = new Map()
  const createdFor = (row) => instant(row.created_time ?? source.extracted_at)
  const evidence = (a) => { if (!a.submitted_on) a.submission_evidence='notion_explicit' }
  const dateOnly = (v) => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null
  const http = (input) => typeof input==='string' && /^https?:\/\/[^/?#@\s]+([/?#][^\s]*)?$/i.test(input) ? input : null
  const supported = new Set(['paragraph','heading_1','heading_2','heading_3','bulleted_list_item','numbered_list_item','toggle','to_do','quote','callout','divider','code'])
  for (const page of source.applications) {
    const sourceId = normalizedId(page.id)
    if (config.excluded_pages.map(normalizedId).includes(sourceId)) continue
    if (bySource.has(sourceId)) { block.push('DUPLICATE_PAGE_ID'); continue }
    const company = value(page,'회사명')
    if (typeof company!=='string' || !company || company.length>120) { block.push('MISSING_COMPANY'); continue }
    const created_at = createdFor(page)
    const appId = uuid(`application:${sourceId}`)
    const companyId = uuid(`company:${sourceId}`)
    const deadline=value(page,'공고 마감')
    const deadlineValue=deadline?.end ?? deadline?.start
    const state=value(page,'상태')
    const salary=value(page,'예상 연봉')
    const salaryRange = typeof salary==='string' ? /^([\d,]+)만\s*[~–-]\s*([\d,]+)만\s*원(?:\s*\(.+\))?$/.exec(salary) : null
    const amount = (part) => Number(part.replaceAll(',','')) * 10000
    const submitted_on=dateOnly(value(page,'지원일')?.start)
    const { blocks: content = [] } = page
    const body = content.filter((b)=>b.text).map((b)=>b.type==='to_do' ? `- [${b.checked?'x':' '}] ${b.text}`:b.text).join('\n')
    if (content.some((b)=>!supported.has(b.type))) warnings.push('UNSUPPORTED_BLOCK_PRESERVED_IN_SNAPSHOT')
    const notes = [body, state && `이관 전 상태: ${state}`,value(page,'기업 규모') && `기업 규모: ${value(page,'기업 규모')}`,
      value(page,'병특') && `병특: ${value(page,'병특')}`,value(page,'할 일') && `이전 할 일: ${value(page,'할 일')}`,
      typeof salary==='string' && `이관 전 예상 연봉: ${salary}`].filter(Boolean).join('\n')
    if (notes.length>20000) { block.push('NOTES_LIMIT'); continue }
    const rating=value(page,'평점')
    const a = {id:appId,company_id:companyId,title:null,posting_url:http(value(page,'공고 링크')),role:value(page,'직군'),region:value(page,'지역'),
      education:value(page,'학력'),experience:value(page,'경력'),notes:notes||null,tags:Array.isArray(value(page,'비고'))?value(page,'비고'):[],
      annual_salary_min_krw:typeof salary==='number' ? salary : salaryRange ? amount(salaryRange[1]) : null,
      annual_salary_max_krw:salaryRange ? amount(salaryRange[2]) : null,
      rating:Number.isInteger(rating)&&rating>=1&&rating<=5?rating:null,intent:state==='지원 예정'?'planned':'reviewing',
      submitted_on,submission_evidence:null,archived_at:null, deadline_on:dateOnly(deadlineValue),
      deadline_at:deadlineValue&&!dateOnly(deadlineValue)?instant(deadlineValue):null,created_at,updated_at:created_at,revision:1}
    if (state && !['검토 중','지원 예정'].includes(state)) evidence(a)
    plan.companies.push({id:companyId,name:company,logo_blob_id:null,created_at,updated_at:created_at,revision:1})
    plan.applications.push(a)
    bySource.set(sourceId,{a,page})
    const checks = content.filter((b)=>b.type==='to_do'&&b.text)
    for (const [i,item] of checks.entries()) if (item.text.length<=160) plan.checklist_items.push({
      id:uuid(`check:${item.id}`),application_id:appId,stage_id:null,section:'application',label:item.text,checked:!!item.checked,
      position:i,updated_at:created_at,revision:1,
    }); else warnings.push('LONG_CHECKLIST_PRESERVED_IN_NOTES')
    const schedule=value(page,'전형 일시')
    const name=value(page,'다음 전형')
    if (schedule?.start) {
      evidence(a)
      const starts = schedule.start
      plan.stages.push({id:uuid(`schedule:${sourceId}`),application_id:appId,kind:kindMap[name]??'other',
        label:kindMap[name]&&name!=='기타'?null:name||'Notion에서 이관한 일정',attempt_no:1,format:formatMap[value(page,'방식')]??'unknown',
        activity:'planned',result:null,decided_on:null,planned_on:dateOnly(starts),starts_at:dateOnly(starts)?null:instant(starts),
        ends_at:schedule.end&&!dateOnly(schedule.end)&&!dateOnly(starts)?instant(schedule.end):null,
        venue:http(value(page,'장소·접속 링크'))?null:value(page,'장소·접속 링크'),join_url:http(value(page,'장소·접속 링크')),notes:null,created_at})
    }
    const attach = value(page,'제출본')
    if (Array.isArray(attach)) for (const [i,item] of attach.entries()) {
      const spec = config.assets.find((file) => normalizedId(file.page_id)===sourceId && file.name===item.name)
      if (!spec) { block.push('SUBMITTED_FILE_NOT_PROVIDED'); continue }
      if ((await stat(spec.path)).size>26214400) { block.push('SUBMITTED_FILE_TOO_LARGE'); continue }
      const bytes=await readFile(spec.path)
      if (!bytes.subarray(0,5).equals(Buffer.from('%PDF-')) || item.name.length>160) { block.push('INVALID_SUBMITTED_FILE'); continue }
      const key=`notion:${sourceId}:${i}`; const blobId=uuid(`blob:${key}`); const documentId=uuid(`document:${key}`); const versionId=uuid(`version:${key}`)
      const storage_key=`${uuid('notion-source')}/${blobId}`
      files[`files/${storage_key}`]=bytes
      plan.blobs.push({id:blobId,storage_key,purpose:'pdf',filename:item.name,mime:'application/pdf',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),state:'complete',expires_at:created_at})
      plan.documents.push({id:documentId,name:item.name,kind:'other',created_at})
      plan.document_versions.push({id:versionId,document_id:documentId,version_no:1,label:'Notion 제출본',blob_id:blobId,external_url:null,commit_sha:null,created_at})
      plan.submissions.push({application_id:appId,version_id:versionId,linked_at:created_at})
    }
  }
  const outcomes = new Map()
  const recordOutcome = (a,result,date,note) => {
    if (['합격','통과','최종 합격','불합격','탈락','지원 철회'].includes(result)) {
      const decision=['합격','통과','최종 합격'].includes(result)?'pass':['불합격','탈락'].includes(result)?'fail':null
      const disposition=result==='지원 철회'?'withdrawn':'none'
      const existing=outcomes.get(a.id)
      if (existing && (existing.decision!==decision || existing.disposition!==disposition)) { block.push('FINAL_OUTCOME_CONFLICT'); return }
      evidence(a)
      outcomes.set(a.id,{application_id:a.id,decision,decision_on:decision?date??existing?.decision_on??null:null,disposition,disposition_on:disposition==='withdrawn'?date??null:null,note:note??existing?.note??null})
    } else if (result) warnings.push('FINAL_OUTCOME_NOT_INFERRED')
  }
  for (const {a,page} of bySource.values()) recordOutcome(a,value(page,'최종 결과'),null,null)
  const seen=new Set()
  const sorted=[...source.results].sort((a,b)=>(value(a,'결과일')?.start??createdFor(a)).localeCompare(value(b,'결과일')?.start??createdFor(b))||a.id.localeCompare(b.id))
  for (const row of sorted) {
    const resultId=normalizedId(row.id)
    if (seen.has(resultId)) { block.push('DUPLICATE_RESULT_ID'); continue }
    seen.add(resultId)
    const relation=value(row,'공고')
    const a=Array.isArray(relation)&&relation.length===1?bySource.get(normalizedId(relation[0].id))?.a:null
    if (!a) { block.push('MISSING_RESULT_RELATION'); continue }
    const rawKind=value(row,'전형'); const rawResult=value(row,'결과'); const date=dateOnly(value(row,'결과일')?.start)
    const note=value(row,'기록')
    if (rawKind==='지원 전체') { recordOutcome(a,rawResult,date,note); continue }
    const kind=kindMap[rawKind]??'other'
    const statuses={'통과':'pass','합격':'pass','탈락':'fail','불합격':'fail','미응시·철회':'no_show','미응시':'no_show','철회':'withdrawn'}
    const result=statuses[rawResult]??null
    if (!result && rawResult && rawResult!=='대기') { block.push('UNKNOWN_STAGE_RESULT'); continue }
    if (plan.stages.some((s)=>s.application_id===a.id&&s.kind===kind&&s.result===null&&s.activity==='planned')) {
      warnings.push('SCHEDULE_AND_RESULT_PRESERVED_SEPARATELY')
    }
    evidence(a)
    plan.stages.push({id:uuid(`result:${resultId}`),application_id:a.id,kind,label:kind==='other'?rawKind||'이관한 전형':null,
      attempt_no:plan.stages.filter((s)=>s.application_id===a.id&&s.kind===kind).length+1,
      format:'unknown',activity:result?'completed':'waiting',result,decided_on:result?date:null,planned_on:null,starts_at:null,ends_at:null,
      venue:null,join_url:null,notes:[rawResult==='미응시·철회'?rawResult:null,note].filter(Boolean).join('\n')||null,created_at:createdFor(row)})
  }
  plan.application_outcomes.push(...outcomes.values())
  const archiveIds = new Set()
  for (const page of source.supporting ?? []) {
    const sourceId = normalizedId(page.id)
    if (archiveIds.has(sourceId)) { block.push('DUPLICATE_SOURCE_ARCHIVE_ID'); continue }
    archiveIds.add(sourceId)
    const markdown = page.markdown ?? page.blocks?.map((item) =>
      item.type==='to_do' ? `- [${item.checked?'x':' '}] ${item.text}` : item.text).join('\n')
    if (!markdown?.trim()) { warnings.push('EMPTY_SOURCE_ARCHIVE'); continue }
    if (markdown.length > 100000) { block.push('SOURCE_ARCHIVE_LIMIT'); continue }
    const documentId = uuid(`source-document:${sourceId}`)
    const created_at = createdFor(page)
    plan.documents.push({id:documentId,name:page.title?.trim().slice(0,160)||'Notion 참고 자료',kind:'other',created_at})
    plan.document_versions.push({id:uuid(`source-version:${sourceId}`),document_id:documentId,version_no:1,
      label:'Notion 원문',blob_id:null,external_url:null,commit_sha:null,source_markdown:markdown,created_at})
  }
  return {data:plan,files,report:{blocked:block,warnings,applications:plan.applications.length,results:plan.stages.length,files:plan.blobs.length,supporting:source.supporting?.length??0}}
}

export const toWebBatch = (snapshot, prepared) => {
  if (prepared.report.blocked.length || prepared.files.length) {
    throw new Error('누락되거나 별도 파일 반입이 필요한 항목이 있어요. 기존 이관 검사 결과를 확인하세요.')
  }
  const plan = prepared.data
  const sourceById = new Map(snapshot.applications.map((page) => [uuid(`application:${normalizedId(page.id)}`), page.id]))
  const companyById = new Map(plan.companies.map((company) => [company.id,company.name]))
  const fieldsFor = (record, keys) => Object.fromEntries(Object.entries(record).filter(([key]) => keys.includes(key)))
  const applications = plan.applications.map((record) => {
    const {id,company_id,submission_evidence} = record
    const fields = fieldsFor(record,['title','posting_url','role','region','education','experience','notes','tags','annual_salary_min_krw',
      'annual_salary_max_krw','rating','intent','submitted_on','deadline_on','deadline_at'])
    const source_id = sourceById.get(id)
    const company_name = companyById.get(company_id)
    if (!source_id || !company_name) throw new Error('원본 공고 또는 회사를 찾을 수 없어요.')
    const outcome = plan.application_outcomes.find((entry) => entry.application_id===id)
    return {
      source_id,fields:{company_name,...fields},submission_evidence,
      checklist:plan.checklist_items.filter((entry) => entry.application_id===id && entry.stage_id===null)
        .map(({label,checked}) => ({label,checked})),
      stages:plan.stages.filter((entry) => entry.application_id===id)
        .map((stage) => fieldsFor(stage,['kind','label','format','activity','result','decided_on','planned_on','starts_at','ends_at','venue','join_url','notes'])),
      ...(outcome ? {outcome:fieldsFor(outcome,['decision','decision_on','disposition','disposition_on','note'])} : {}),
    }
  })
  if (!applications.length || applications.length > 50) throw new Error('공고를 1개 이상 50개 이하로 나눠 주세요.')
  return {version:1,applications}
}

export const toWebArchives = (prepared) => {
  if (prepared.report.blocked.length) throw new Error('차단 항목이 있어 Notion 원문을 내보낼 수 없어요.')
  const docs = new Map(prepared.data.documents.map((doc) => [doc.id,doc.name]))
  const archives = prepared.data.document_versions.filter((version) => version.source_markdown)
    .map((version) => ({
      document_id:version.document_id,version_id:version.id,name:docs.get(version.document_id),markdown:version.source_markdown,
    }))
  if (!archives.length || archives.length > 25) throw new Error('원문을 1개 이상 25개 이하로 나눠 주세요.')
  return {version:1,archives}
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const [verb,configPath,snapshotPath,owner,approvedDigest,ref]=process.argv.slice(2)
    if (!['extract','dry-run','apply','verify','apply-hosted','verify-hosted','web-batch','web-archives'].includes(verb)||!configPath||!snapshotPath) {
      throw new Error('이관 명령과 설정·스냅샷 경로를 지정하세요.')
    }
    const config=configSchema.parse(JSON.parse(await readFile(configPath,'utf8')))
    if (verb==='extract') {
      const data=await extract(config,process.env.NEXT_ROLE_NOTION_READ_TOKEN)
      await writeFile(snapshotPath,JSON.stringify(data,null,2),{flag:'wx',mode:0o600})
      console.log(`Notion 스냅샷 완료 · 공고 ${data.applications.length}개, 결과 ${data.results.length}개`)
    } else {
      const source=await readFile(snapshotPath,'utf8')
      const snapshot=JSON.parse(source)
      const backup=await prepare(snapshot,config)
      const digest=createHash('sha256').update(source).update('\0').update(JSON.stringify(backup.data)).digest('hex')
      console.log(JSON.stringify({ ...backup.report, digest }))
      if (backup.report.blocked.length) throw new Error('차단 항목을 해결한 뒤 다시 실행하세요.')
      if (verb==='web-batch' || verb==='web-archives') {
        if (!owner) throw new Error('반입용 JSON을 저장할 파일 경로를 지정하세요.')
        await writeFile(owner,JSON.stringify(verb==='web-batch' ? toWebBatch(snapshot,backup) : toWebArchives(backup),null,2),{flag:'wx',mode:0o600})
        console.log('일괄 가져오기 JSON을 저장했어요.')
      }
      if (verb==='apply' || verb.endsWith('-hosted')) {
        if (approvedDigest!==digest) throw new Error('먼저 검사한 동일한 스냅샷의 digest를 적용 명령에 지정하세요.')
        if (verb==='apply') await restoreLocal(backup,process.env,owner)
        else {
          const result=await restoreHosted(backup,process.env,owner,ref,verb==='verify-hosted')
          console.log(result==='applied' ? '호스팅 대상에 반입했고 기록과 파일을 확인했어요.' : '호스팅 대상의 기록과 파일이 이관 계획과 일치해요.')
        }
      }
      if (verb==='verify') await verifyLocal(backup,process.env,owner)
    }
  } catch (error) {
    const allowed=error instanceof Error && !('body' in error) && !('code' in error)
    console.error(allowed && /^[가-힣]/.test(error.message) ? error.message : 'Notion 이관에 실패했어요. 설정, 네트워크, DB와 스냅샷 상태를 확인하세요.')
    process.exitCode=1
  }
}
