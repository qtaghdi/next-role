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
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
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
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner])
    await db.exec('set role authenticated')
    expect((await db.query('select workspace_documents() as data')).rows[0].data.versions).toEqual([])
    expect((await db.query('select workspace_templates() as data')).rows[0].data)
      .toMatchObject([{body:source.supporting[0].markdown}])
    await db.exec('reset role')
    await expect(db.query('insert into public.submissions(owner_id,application_id,version_id) values ($1,$2,$3)',
      [owner,backup.data.applications[0].id,archive.id])).rejects.toMatchObject({code:'23514'})
    objects.set(`${owner}/${blobId}`,new Blob(['changed']))
    await expect(apply()).rejects.toThrow('첨부 파일')
    await db.exec("update public.companies set name='사용자가 수정한 합성 회사'")
    await expect(apply()).rejects.toThrow('기록이 달라요')
    expect(bucket.upload).toHaveBeenCalledTimes(1)
    expect(bucket.remove).not.toHaveBeenCalled()
  } finally {
    await db.close()
  }
},20_000)
