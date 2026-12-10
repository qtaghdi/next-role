import { createClient } from '@supabase/supabase-js'
import { readFile, stat } from 'node:fs/promises'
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
  const db = new Client({connectionString:env.DB_URL})
  const client = createClient(env.API_URL,env.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  const uploaded = []
  let committing = false
  await db.connect()
  try {
    await db.query('begin')
    // Prevent application writes while confirming and filling an empty target.
    await db.query(`lock table ${tables.map((table)=>'public.'+table).join(',')} in share row exclusive mode`)
    const {rowCount} = await db.query('select 1 from private.app_owners where auth_user_id=$1',[z.uuid().parse(owner)])
    if (!rowCount) throw new Error('복원 환경에서 사용할 소유자를 먼저 등록하세요.')
    for (const table of tables) {
      const result = await db.query(`select 1 from public.${table} limit 1`)
      if (result.rowCount) throw new Error('복원 대상이 비어 있지 않아요. 기존 데이터를 덮어쓰지 않아요.')
    }
    for (const b of backup.data.blobs) {
      const key = `${owner}/${b.id}`
      const {error} = await client.storage.from('next-role-files').upload(key,new Uint8Array(backup.files[`files/${b.storage_key}`]).buffer,{contentType:b.mime,upsert:false})
      if (error) throw new Error('복원 파일을 업로드할 수 없어요.')
      uploaded.push(key)
    }
    for (const table of tables) {
      const input = backup.data[table].map((row) => ({
        ...row, owner_id:owner,
        ...(table==='companies' ? {logo_blob_id:null} : {}),
        ...(table==='blobs' ? {storage_key:`${owner}/${row.id}`,state:'complete'} : {}),
      }))
      await db.query(`insert into public.${table} select * from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,[JSON.stringify(input)])
    }
    for (const company of backup.data.companies) {
      if (company.logo_blob_id) await db.query('update public.companies set logo_blob_id=$1 where id=$2 and owner_id=$3',[company.logo_blob_id,company.id,owner])
    }
    committing = true
    await db.query('commit')
  } catch (error) {
    await db.query('rollback').catch(() => undefined)
    if (uploaded.length && !committing) {
      const cleanup = await client.storage.from('next-role-files').remove(uploaded)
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
