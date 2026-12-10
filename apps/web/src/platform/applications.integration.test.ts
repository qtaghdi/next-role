import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const db = new PGlite()
const owner = '9c5fa8ac-fb98-48f7-b214-056d2a969aaf'
const other = 'df2981f5-c45b-4b3e-ada7-e6c27fd647a3'
const request = '58f82149-1516-4801-bab1-a59ec4c4c451'
const asActor = async (role: 'authenticated' | 'anon', id = '') => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await db.exec(role === 'anon' ? 'set role anon' : 'set role authenticated')
}
const create = (requestId: string, company = '합성회사', url = 'https://example.com/job') =>
  db.query<{ id: string }>('select public.application_create($1,$2,null,$3) as id', [requestId, company, url])

beforeAll(async () => {
  // Real PostgreSQL in PGlite with only auth.uid() and the Supabase roles stubbed.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    revoke all on schema auth from public, anon, authenticated;
  `)
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261210000000_create_applications.sql', import.meta.url), 'utf8'))
  await db.query('insert into auth.users(id) values ($1),($2)', [owner, other])
  await db.query('insert into private.app_owners(auth_user_id) values ($1)', [owner])
}, 20_000)

afterAll(async () => { await db.close() })

describe('application SQL and RLS', () => {
  it('creates once, exposes a checklist on relogin, and blocks other actors', async () => {
    await asActor('authenticated', owner)
    const { rows: [created] } = await create(request)
    expect(await create(request)).toMatchObject({ rows: [created] })
    await expect(create(request, '다른 회사')).rejects.toMatchObject({ code: '22023' })
    await expect(db.query('insert into public.applications(owner_id) values ($1)', [owner])).rejects.toMatchObject({ code: '42501' })

    await asActor('anon')
    await expect(db.query('select * from public.application_list()')).rejects.toMatchObject({ code: '42501' })
    await asActor('authenticated', other)
    expect(await db.query('select public.application_access() as allowed')).toMatchObject({ rows: [{ allowed: false }] })
    expect(await db.query('select * from public.application_list()')).toMatchObject({ rows: [] })
    expect(await db.query('select * from public.application_get($1)', [created.id])).toMatchObject({ rows: [] })
    await expect(create(crypto.randomUUID())).rejects.toMatchObject({ code: '42501' })

    await asActor('authenticated', owner)
    const result = await db.query<{ company_name: string; checklist: unknown[] }>('select * from public.application_get($1)', [created.id])
    expect(result.rows[0]?.company_name).toBe('합성회사')
    expect(result.rows[0]?.checklist).toHaveLength(3)
    expect(await db.query('select * from public.application_list()')).toMatchObject({ rows: [{ id: created.id }] })
  })

  it('does not leave records behind when a transaction fails', async () => {
    // Force the last checklist insertion to fail inside the RPC using a test-only constraint.
    await db.exec("reset role; alter table public.checklist_items add constraint test_force_abort check(position < 2) not valid;")
    try {
      await asActor('authenticated', owner)
      await expect(create(crypto.randomUUID(), '저장 실패 회사')).rejects.toMatchObject({ code: '23514' })
      expect(await db.query("select id from public.companies where name = '저장 실패 회사'")).toMatchObject({ rows: [] })
    } finally {
      await db.exec('reset role; alter table public.checklist_items drop constraint test_force_abort;')
    }
  })
})
