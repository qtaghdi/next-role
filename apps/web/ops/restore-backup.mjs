import { createClient } from '@supabase/supabase-js'
import { readFile, readdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Client } from 'pg'
import { strFromU8, unzipSync } from 'fflate'
import { z } from 'zod'
import { fileURLToPath } from 'node:url'
import { openBackup } from '../src/features/workspace/backup-crypto.ts'

const tables = ['companies','applications','stages','checklist_items','interview_questions','application_outcomes','documents','blobs','document_versions','submissions']
const fileInfo = z.object({
  id:z.uuid(), storage_key:z.string().regex(/^[0-9a-f-]+\/[0-9a-f-]+$/), size:z.number().int().positive().max(26214400),
  mime:z.enum(['application/pdf','image/png','image/jpeg','image/webp']), sha256:z.string().regex(/^[0-9a-f]{64}$/),
})
const maxBytes = 260*1024*1024
const rows = z.array(z.record(z.string(),z.unknown()))
export async function readBackup(path, password) {
  if ((await stat(path)).size > maxBytes) throw new Error('백업이 복원 도구의 크기 한도를 넘었어요.')
  const encrypted = await readFile(path)
  let extracted = 0
  const files = unzipSync(await openBackup(encrypted,password),{filter:(entry) => {
    extracted += entry.originalSize
    if (extracted > maxBytes) throw new Error('압축을 푼 백업 크기가 한도를 넘었어요.')
    return entry.name === 'manifest.json' || /^files\/[0-9a-f-]+\/[0-9a-f-]+$/.test(entry.name)
  }})
  if (!files['manifest.json']) throw new Error('백업 명세가 없어요.')
  const data = JSON.parse(strFromU8(files['manifest.json']))
  if (data.schema_version !== 1) throw new Error('지원되지 않는 백업 스키마예요.')
  for (const table of tables) rows.parse(data[table])
  for (const blob of z.array(fileInfo).parse(data.blobs)) {
    const bytes = files[`files/${blob.storage_key}`]
    if (!bytes || bytes.length!==blob.size || createHash('sha256').update(bytes).digest('hex')!==blob.sha256) {
      throw new Error('누락되거나 체크섬이 다른 첨부 파일이 있어요.')
    }
  }
  return { data, files }
}

export async function restoreLocal(backup, env, owner) {
  const api = new URL(env.API_URL)
  const database = new URL(env.DB_URL)
  if (api.hostname!=='127.0.0.1' || api.port!=='56321' || database.hostname!=='127.0.0.1' || database.port!=='56322') {
    throw new Error('전용 로컬 복원 환경만 사용할 수 있어요.')
  }
  return restore(backup,new Client({connectionString:env.DB_URL}),storageClient(env.API_URL,env.SERVICE_ROLE_KEY),owner)
}

const storageClient = (url,key) => createClient(url,key,{
  auth:{persistSession:false,autoRefreshToken:false},
  global:{ fetch:(input,init) => fetch(input,{...init,signal:AbortSignal.timeout(30_000)}) },
}).storage.from('next-role-files')

export function hostedTarget(env, ref, { requireStorageKey=true }={}) {
  if (!/^[a-z0-9]{20}$/.test(ref ?? '')) throw new Error('호스팅 프로젝트 ref를 지정하세요.')
  if (!env.NEXT_ROLE_SUPABASE_DATABASE_URL || (requireStorageKey && !env.NEXT_ROLE_SUPABASE_SERVICE_KEY)) {
    throw new Error(requireStorageKey ? '호스팅 DB 연결과 서비스 키를 운영자 환경에 설정하세요.' : '호스팅 DB 연결을 운영자 환경에 설정하세요.')
  }
  const database = new URL(env.NEXT_ROLE_SUPABASE_DATABASE_URL)
  const direct = database.hostname === `db.${ref}.supabase.co` && database.username === 'postgres'
  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(database.hostname) && database.username === `postgres.${ref}`
  if (!['postgres:','postgresql:'].includes(database.protocol) || !(direct || pooler) ||
      (database.port && database.port !== '5432') || database.pathname !== '/postgres' ||
      !database.password || database.hash || [...database.searchParams].some(([name,value]) => name !== 'sslmode' || value !== 'verify-full')) {
    throw new Error('프로젝트 ref와 일치하는 Postgres 직접 연결 또는 세션 풀러 연결이 필요해요.')
  }
  database.search = ''
  return { database:database.href, api:`https://${ref}.supabase.co` }
}

const targetRows = (backup,table,owner) => backup.data[table].map((row) => ({
  ...row, owner_id:owner,
  ...(table==='blobs' ? {storage_key:`${owner}/${row.id}`,state:'complete'} : {}),
}))

async function assertFiles(backup,bucket,owner) {
  for (const file of backup.data.blobs) {
    const found = await bucket.download(`${owner}/${file.id}`)
    if (found.error || !found.data || found.data.size !== file.size ||
        createHash('sha256').update(new Uint8Array(await found.data.arrayBuffer())).digest('hex') !== file.sha256) {
      throw new Error('복원 대상의 첨부 파일을 검증할 수 없어요.')
    }
  }
}

async function assertRows(db,backup,owner) {
  for (const table of tables) {
    const {rows:[{identical}]} = await db.query(`
      with actual as (select to_jsonb(entry) as value from public.${table} as entry),
           expected as (select to_jsonb(entry) as value from jsonb_populate_recordset(null::public.${table}, $1::jsonb) as entry)
      select not exists (select value from actual except all select value from expected)
         and not exists (select value from expected except all select value from actual) as identical
    `,[JSON.stringify(targetRows(backup,table,owner))])
    if (!identical) throw new Error('스냅샷과 복원 대상의 기록이 달라요. 기존 기록은 그대로 두고 중단했어요.')
  }
}

const importKey = (table) => table==='submissions'
  ? 'actual.owner_id=expected.owner_id and actual.application_id=expected.application_id and actual.version_id=expected.version_id'
  : table==='application_outcomes' ? 'actual.application_id=expected.application_id' : 'actual.id=expected.id'

async function importedState(db,backup,owner) {
  let planned=0, found=0, identical=0
  for (const table of tables) {
    const expected=targetRows(backup,table,owner)
    if (!expected.length) continue
    const {rows:[row]} = await db.query(`
      select count(actual.owner_id)::int as found,
             count(*) filter (where to_jsonb(actual)=to_jsonb(expected))::int as identical
      from jsonb_populate_recordset(null::public.${table}, $1::jsonb) expected
      left join public.${table} actual on ${importKey(table)}
    `,[JSON.stringify(expected)])
    planned+=expected.length
    found+=row.found
    identical+=row.identical
  }
  if (!planned) throw new Error('추가로 이관할 기록이 없어요.')
  if (!found) return 'new'
  if (identical===planned) return 'verified'
  throw new Error('이전 반입 기록과 겹치거나 내용이 달라요. 기존 기록을 바꾸지 않고 중단했어요.')
}

async function assertNoDuplicatePostings(db,backup,owner) {
  if (!backup.data.applications.length) return
  const {rows:[{conflict}]} = await db.query(`
    with planned as (
      select lower(btrim(company->>'name')) as company_name,
        nullif(regexp_replace(btrim(app->>'posting_url'), '/+$', ''), '') as posting_url
      from jsonb_array_elements($1::jsonb) app
      join jsonb_array_elements($2::jsonb) company on app->>'company_id'=company->>'id'
    )
    select exists (
      select 1 from public.applications actual
      join public.companies company on company.id=actual.company_id and company.owner_id=actual.owner_id
      cross join planned
      where actual.owner_id=$3 and (
        (planned.posting_url is not null and regexp_replace(btrim(actual.posting_url), '/+$', '')=planned.posting_url) or
        (lower(btrim(company.name))=planned.company_name and (planned.posting_url is null or nullif(btrim(actual.posting_url),'') is null))
      )
    ) as conflict
  `,[JSON.stringify(backup.data.applications),JSON.stringify(backup.data.companies),owner])
  if (conflict) throw new Error('기존 공고와 링크가 같거나 회사명만으로는 구분할 수 없는 행이 있어요. 기존 기록을 그대로 두고 중단했어요.')
}

async function assertHostedSchema(db) {
  const entries = await readdir(new URL('../../../supabase/migrations/',import.meta.url))
  const expected = entries.filter((entry) => /^\d{14}_.+\.sql$/.test(entry)).map((entry) => entry.slice(0,14))
  const {rows} = await db.query('select version from supabase_migrations.schema_migrations')
  if (!expected.length || expected.some((version) => !rows.some((row) => row.version === version))) {
    throw new Error('호스팅 대상에 필요한 Next Role 마이그레이션을 먼저 적용하세요.')
  }
  const {rowCount} = await db.query("select 1 from storage.buckets where id='next-role-files' and public=false")
  if (!rowCount) throw new Error('호스팅 대상에 비공개 파일 버킷이 필요해요.')
}

export async function restoreHosted(backup,env,owner,ref,verifyOnly,{append=false}={}) {
  const requireStorageKey = !append || backup.data.blobs.length>0
  const {database,api} = hostedTarget(env,ref,{requireStorageKey})
  const caPath = env.NEXT_ROLE_SUPABASE_DATABASE_CA_FILE
  const db = new Client({
    connectionString:database, connectionTimeoutMillis:15_000, statement_timeout:60_000,
    idle_in_transaction_session_timeout:180_000,
    ssl:{rejectUnauthorized:true,...(caPath ? {ca:await readFile(caPath,'utf8')} : {})},
  })
  const bucket = requireStorageKey ? storageClient(api,env.NEXT_ROLE_SUPABASE_SERVICE_KEY) : null
  return restore(backup,db,bucket,owner,{hosted:true,verifyOnly,append})
}

export async function restore(backup,db,bucket,owner,{hosted=false,verifyOnly=false,append=false}={}) {
  if (append && !hosted) throw new Error('추가 이관은 별도 호스팅 이관 명령으로 실행하세요.')
  const uploaded = []
  let committing = false
  await db.connect()
  try {
    await db.query('begin')
    if (hosted) await assertHostedSchema(db)
    // Prevent application writes during duplicate checks, insertion, and verification.
    await db.query(`lock table private.app_owners, ${tables.map((table)=>'public.'+table).join(',')} in share row exclusive mode`)
    const {rowCount} = await db.query('select 1 from private.app_owners where auth_user_id=$1',[z.uuid().parse(owner)])
    if (!rowCount) throw new Error('복원 환경에서 사용할 소유자를 먼저 등록하세요.')
    if (append) {
      const status = await importedState(db,backup,owner)
      if (status==='verified') {
        await assertFiles(backup,bucket,owner)
        await db.query('rollback')
        return 'verified'
      }
      if (verifyOnly) throw new Error('아직 이 스냅샷이 반입되지 않았어요.')
      await assertNoDuplicatePostings(db,backup,owner)
    } else {
      const {rows:[{occupied}]} = await db.query(
        `select exists (${tables.map((table) => `select 1 from public.${table}`).join(' union all ')}) as occupied`)
      if (verifyOnly || occupied) {
        if (!hosted) throw new Error('복원 대상이 비어 있지 않아요. 기존 데이터를 덮어쓰지 않아요.')
        await assertRows(db,backup,owner)
        await assertFiles(backup,bucket,owner)
        await db.query('rollback')
        return 'verified'
      }
    }
    for (const b of backup.data.blobs) {
      const key = `${owner}/${b.id}`
      const {error} = await bucket.upload(key,new Uint8Array(backup.files[`files/${b.storage_key}`]).buffer,{contentType:b.mime,upsert:false})
      if (error) throw new Error('복원 파일을 업로드할 수 없어요.')
      uploaded.push(key)
    }
    for (const table of tables) {
      const input = targetRows(backup,table,owner)
      if (table==='companies') for (const row of input) row.logo_blob_id = null
      await db.query(`insert into public.${table} select * from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,[JSON.stringify(input)])
    }
    for (const company of backup.data.companies) {
      if (company.logo_blob_id) await db.query('update public.companies set logo_blob_id=$1 where id=$2 and owner_id=$3',[company.logo_blob_id,company.id,owner])
    }
    if (hosted) {
      if (append) {
        if (await importedState(db,backup,owner)!=='verified') throw new Error('추가로 이관한 기록을 확인할 수 없어요.')
      } else await assertRows(db,backup,owner)
      await assertFiles(backup,bucket,owner)
    }
    committing = true
    await db.query('commit')
    return 'applied'
  } catch (error) {
    await db.query('rollback').catch(() => undefined)
    if (uploaded.length && !committing) {
      const cleanup = await bucket.remove(uploaded)
      if (cleanup.error) throw new Error('복원에 실패했고 임시 파일도 모두 정리하지 못했어요.',{cause:error})
    }
    throw error
  } finally { await db.end() }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode,path,owner] = process.argv.slice(2)
  if (!['--check','--apply'].includes(mode) || !path || !process.env.NEXT_ROLE_BACKUP_PASSWORD) {
    console.error('NEXT_ROLE_BACKUP_PASSWORD를 설정하고 --check 파일 또는 --apply 파일 소유자-UUID를 지정하세요.')
    process.exitCode = 1
  } else {
    try {
      const backup = await readBackup(path,process.env.NEXT_ROLE_BACKUP_PASSWORD)
      if (mode==='--apply') await restoreLocal(backup,process.env,owner)
      console.log(`백업 ${mode==='--apply' ? '복원' : '검사'} 완료 · 공고 ${backup.data.applications.length}개, 파일 ${backup.data.blobs.length}개`)
    } catch (error) {
      console.error(error instanceof Error ? error.message : '백업 작업에 실패했어요.')
      process.exitCode = 1
    }
  }
}

export async function verifyLocal(backup, env, owner) {
  if (new URL(env.DB_URL).hostname!=='127.0.0.1' || new URL(env.DB_URL).port!=='56322' ||
      new URL(env.API_URL).hostname!=='127.0.0.1' || new URL(env.API_URL).port!=='56321') throw new Error('전용 로컬 검증 대상만 허용해요.')
  const id=z.uuid().parse(owner)
  const db=new Client({connectionString:env.DB_URL})
  const client=createClient(env.API_URL,env.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  await db.connect()
  try {
    for (const table of tables) {
      const {rows:[{count}]}=await db.query(`select count(*)::int as count from public.${table} where owner_id=$1`,[id])
      if (count!==backup.data[table].length) throw new Error('스냅샷과 복원 대상의 기록 수가 달라요.')
    }
    for (const file of backup.data.blobs) {
      const found=await client.storage.from('next-role-files').download(`${id}/${file.id}`)
      if (found.error || !found.data || createHash('sha256').update(new Uint8Array(await found.data.arrayBuffer())).digest('hex')!==file.sha256) {
        throw new Error('복원 대상의 첨부 파일을 검증할 수 없어요.')
      }
    }
    console.log('복원 기록 수와 모든 첨부 파일 해시를 확인했어요.')
  } finally { await db.end() }
}
