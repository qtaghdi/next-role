import { PGlite } from '@electric-sql/pglite'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { expect, it, vi } from 'vitest'
import { prepare } from './notion.mjs'
import { hostedTarget, restore } from './restore-backup.mjs'

const ref = 'abcdefghijklmnopqrst'
const env = {
  NEXT_ROLE_SUPABASE_SERVICE_KEY:'synthetic',
  NEXT_ROLE_SUPABASE_DATABASE_URL:`postgresql://postgres.${ref}:synthetic@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres?sslmode=verify-full`,
}
it('binds the hosted API and database to the same ref and requires verified TLS', () => {
  expect(() => hostedTarget({...env,NEXT_ROLE_SUPABASE_SERVICE_KEY:undefined},ref)).toThrow('서비스 키')
  expect(hostedTarget({...env,NEXT_ROLE_SUPABASE_SERVICE_KEY:undefined},ref,{requireStorageKey:false}).api).toBe(`https://${ref}.supabase.co`)
  expect(hostedTarget(env,ref).api).toBe(`https://${ref}.supabase.co`)
  expect(() => hostedTarget(env,'01234567890123456789')).toThrow('프로젝트 ref')
  for (const url of [env.NEXT_ROLE_SUPABASE_DATABASE_URL.replace('5432','6543'),
    env.NEXT_ROLE_SUPABASE_DATABASE_URL.replace('verify-full','disable'),
    env.NEXT_ROLE_SUPABASE_DATABASE_URL.replace('pooler.supabase.com','pooler.supabase.com.example.invalid')]) {
    expect(() => hostedTarget({...env,NEXT_ROLE_SUPABASE_DATABASE_URL:url},ref)).toThrow('프로젝트 ref')
  }
})

it('imports once and refuses to overwrite unrelated edits or accept changed files',async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin; create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create schema storage;
      create table storage.buckets (id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects (bucket_id text,name text,metadata jsonb);
      create schema supabase_migrations;
      create table supabase_migrations.schema_migrations (version text primary key);
    `)
    const migrations = new URL('../../../supabase/migrations/',import.meta.url)
    for (const file of (await readdir(migrations)).sort()) {
      await db.exec(await readFile(new URL(file,migrations),'utf8'))
      await db.query('insert into supabase_migrations.schema_migrations values ($1)',[file.slice(0,14)])
    }
    const owner=crypto.randomUUID()
    await db.query('insert into auth.users(id) values ($1)',[owner])
    await db.query('insert into private.app_owners(auth_user_id) values ($1)',[owner])
    const source = {format:1,extracted_at:'2026-12-12T00:00:00Z',
      applications:[{id:crypto.randomUUID(),properties:{회사명:{type:'title',title:[{plain_text:'합성 회사'}]}}}],results:[],
      supporting:[{id:crypto.randomUUID(),title:'합성 참고 자료',markdown:'# 합성 참고 자료\n\n이관한 원문'}]}
    const backup = await prepare(source,{excluded_pages:[],assets:[]})
    const bytes=Buffer.from('%PDF-synthetic')
    const blobId=crypto.randomUUID()
    const storageKey=`${crypto.randomUUID()}/${blobId}`
    backup.data.blobs.push({id:blobId,purpose:'pdf',filename:'fixture.pdf',mime:'application/pdf',state:'complete',
      storage_key:storageKey,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),expires_at:source.extracted_at})
    backup.files[`files/${storageKey}`]=bytes
    const objects=new Map()
    const bucket={
      upload:vi.fn(async (key,value) => { objects.set(key,new Blob([value])); return {error:null} }),
      download:async (key) => ({ data:objects.get(key),error:null }),
      remove:vi.fn(),
    }
    const connection={connect:async()=>{},query:db.query.bind(db),end:async()=>{}}
    const apply=()=>restore(backup,connection,bucket,owner,{hosted:true})
    await db.exec("update storage.buckets set public=true where id='next-role-files'")
    await expect(apply()).rejects.toThrow('비공개 파일 버킷')
    await db.exec("update storage.buckets set public=false where id='next-role-files'")
    await expect(apply()).resolves.toBe('applied')
    await expect(apply()).resolves.toBe('verified')
    expect(bucket.upload).toHaveBeenCalledTimes(1)
    const archive = backup.data.document_versions[0]
    expect((await db.query('select workspace_documents() as data')).rows[0].data.versions)
      .toMatchObject([{source_markdown:source.supporting[0].markdown}])
    await expect(db.query('insert into public.submissions(owner_id,application_id,version_id) values ($1,$2,$3)',
      [owner,backup.data.applications[0].id,archive.id])).rejects.toMatchObject({code:'23514'})
    objects.set(`${owner}/${blobId}`,new Blob(['changed']))
    await expect(apply()).rejects.toThrow('첨부 파일')
    objects.set(`${owner}/${blobId}`,new Blob([bytes]))
    const manualId = crypto.randomUUID()
    const manualCompanyId = crypto.randomUUID()
    await db.query('insert into public.companies(id,owner_id,name) values ($1,$2,$3)',[manualCompanyId,owner,'운영 합성 기록'])
    await db.query('insert into public.applications(id,owner_id,company_id,posting_url) values ($1,$2,$3,$4)',
      [manualId,owner,manualCompanyId,'https://example.test/kept'])
    const appendSource = { ...source,
      applications:[{id:crypto.randomUUID(),properties:{
        회사명:{type:'title',title:[{plain_text:'추가 합성 회사'}]},
        '공고 링크':{type:'url',url:'https://example.test/added'},
      }}],supporting:[] }
    const addition=await prepare(appendSource,{excluded_pages:[],assets:[]})
    const append=(plan, verifyOnly=false) => restore(plan,connection,null,owner,{hosted:true,append:true,verifyOnly})
    await expect(append(addition,true)).rejects.toThrow('아직 이 스냅샷')
    const duplicate=structuredClone(addition)
    duplicate.data.applications[0].posting_url='https://example.test/kept/'
    await expect(append(duplicate)).rejects.toThrow('기존 공고와 링크가 같거나')
    expect((await db.query('select count(*)::int as count from public.applications')).rows[0].count).toBe(2)
    await expect(append(addition)).resolves.toBe('applied')
    await expect(append(addition,true)).resolves.toBe('verified')
    await expect(append(addition)).resolves.toBe('verified')
    const stillManual=await db.query('select posting_url from public.applications where id=$1',[manualId])
    expect(stillManual.rows).toEqual([{posting_url:'https://example.test/kept'}])
    await db.query('update public.applications set title=$1 where id=$2',['합성 사용자 편집',addition.data.applications[0].id])
    await expect(append(addition)).rejects.toThrow('내용이 달라요')
    await db.exec("update public.companies set name='사용자가 수정한 합성 회사'")
    await expect(apply()).rejects.toThrow('기록이 달라요')
    expect(bucket.upload).toHaveBeenCalledTimes(1)
    expect(bucket.remove).not.toHaveBeenCalled()
  } finally {
    await db.close()
  }
},20_000)
