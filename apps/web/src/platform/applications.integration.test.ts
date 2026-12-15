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
const expectRolledBack = async (run: () => Promise<unknown>, code: string) => {
  await db.exec('savepoint expected_error')
  try { await expect(run()).rejects.toMatchObject({code}) }
  finally { await db.exec('rollback to savepoint expected_error; release savepoint expected_error') }
}
const create = (requestId: string, company = '합성회사', url = 'https://example.com/job') =>
  db.query<{ id: string }>('select public.application_create($1,$2,null,$3) as id', [requestId, company, url])

beforeAll(async () => {
  // Real PostgreSQL in PGlite with only auth.uid() and the Supabase roles stubbed.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    revoke all on schema auth from public, anon, authenticated;
    create schema storage;
    create table storage.buckets (id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects (bucket_id text,name text,metadata jsonb);
    grant usage on schema storage to authenticated;
    grant select,insert on storage.objects to authenticated;
    alter table storage.objects enable row level security;
  `)
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261210000000_create_applications.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261210010000_workspace.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261210020000_documents.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261210030000_schedule_ranges.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261212000100_notion_source_documents.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261214000000_calendar_connection.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261214010000_direct_document_attachment.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261214020000_workspace_edit_application.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261214030000_workspace_application_import.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261214031000_workspace_notion_archive_import.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261214032000_workspace_checklist_order.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261214033000_workspace_templates.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261215000000_workspace_task_flows.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261215010000_external_ai.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261215020000_ai_deadline_events.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261215030000_ai_job_discovery.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../../../../supabase/migrations/20261215040000_ai_company_logo.sql', import.meta.url), 'utf8'))
  await db.query('insert into auth.users(id) values ($1),($2)', [owner, other])
  await db.query('insert into private.app_owners(auth_user_id) values ($1)', [owner])
}, 20_000)

afterAll(async () => { await db.close() })

describe('application SQL and RLS', () => {
  it('isolates the AI read and draft permissions and revokes the connection and its credentials together', async () => {
    await db.exec('begin')
    try {
      await asActor('authenticated', owner)
      await create(request)
      await expectRolledBack(() => db.query('select * from public.ai_credentials'), '42501')
      await expectRolledBack(() => db.query("select public.ai_application_summaries($1,'')", [request]), '42501')
      await db.exec('reset role; set role service_role')
      const connection = await db.query<{ id: string }>(
        "insert into public.ai_connections(owner_id,client_id) values($1,'test-client') returning id", [owner])
      const id = connection.rows[0].id
      await db.query("insert into public.ai_credentials(digest,connection_id,kind,expires_at) values(repeat('a',64),$1,'access',now()+interval '1 day')", [id])
      const list = await db.query<{ data: unknown }>("select public.ai_application_summaries($1,'합성') as data", [id])
      expect(list.rows[0].data).toEqual([expect.objectContaining({company_name:'합성회사', status:'reviewing'})])
      expect(Object.keys((list.rows[0].data as Record<string, unknown>[])[0]).sort()).toEqual(
        ['company_name','deadline_at','deadline_on','id','status','title'])
      const fields = { company_name:'두 번째 합성회사', title:'개발자', deadline_on:'2026-12-18' }
      const draft = () => db.query<{ id: string }>('select public.ai_save_draft($1,$2) as id', [id, fields])
      const draftId = (await draft()).rows[0].id
      expect((await draft()).rows[0].id).toBe(draftId)
      expect((await db.query("select public.ai_schedule($1,'2026-12-15','2026-12-22') as data", [id])).rows)
        .toEqual([{data:{events:[],truncated:false}}])
      await asActor('authenticated', other)
      expect((await db.query('select public.workspace_ai_draft($1) as data', [draftId])).rows).toEqual([{data:null}])
      await db.query('select public.workspace_ai_disconnect()')
      await asActor('authenticated', owner)
      expect((await db.query('select public.workspace_ai_draft($1) as data', [draftId])).rows)
        .toEqual([{data:{version:1,applications:[{source_id:draftId,fields}]}}])
      const appCount = await db.query('select count(*)::int as count from public.applications')
      expect(appCount.rows).toEqual([{count:1}])
      await db.query('select public.workspace_ai_disconnect()')
      expect((await db.query('select public.workspace_ai_draft($1) as data', [draftId])).rows).toEqual([{data:null}])
      await db.exec('reset role; set role service_role')
      expect((await db.query('select count(*)::int as count from public.ai_credentials')).rows).toEqual([{count:0}])
      expect((await db.query("select public.ai_application_summaries($1,'') as data", [id])).rows).toEqual([{data:[]}])
    } finally {
      await db.exec('reset role; rollback')
    }
  })

  it('adds discovered postings once and never applies updates to existing applications', async () => {
    await db.exec('begin')
    const fields = {
      company_name: '발굴 검증 회사', title: '프론트엔드 개발자',
      posting_url: 'https://example.com/discovered', notes: 'React 주니어 공고',
    }
    const save = (connectionId: string, payload = fields) => db.query<{ result: { status: string; application_id: string } }>(
      'select public.ai_add_discovered_application($1,$2) as result', [connectionId, payload],
    )
    try {
      await asActor('authenticated', owner)
      await expectRolledBack(() => save(request), '42501')
      await db.exec('reset role; set role service_role')
      await expectRolledBack(() => save(request), '42501')
      const connection = await db.query<{ id: string }>(
        "insert into public.ai_connections(owner_id,client_id) values($1,'test-client') returning id", [owner],
      )
      const id = connection.rows[0].id
      const first = (await save(id)).rows[0].result
      expect(first.status).toBe('created')
      expect((await save(id, { ...fields, title:'수정하면 안 되는 제목' })).rows[0].result)
        .toEqual({ status:'skipped_existing', application_id:first.application_id })
      await expectRolledBack(() => save(id, { ...fields, posting_url:'http://example.com/insecure' }), '22023')
      await asActor('authenticated', owner)
      expect((await db.query('select title, notes, intent, submitted_on from public.applications where id=$1',[first.application_id])).rows)
        .toEqual([{ title:fields.title, notes:fields.notes, intent:'reviewing', submitted_on:null }])
    } finally {
      await db.exec('rollback; reset role')
    }
  })

  it('attaches only a verified logo and never replaces the attached company logo', async () => {
    await db.exec('begin')
    try {
      await asActor('authenticated', owner)
      const application = (await create(request)).rows[0].id
      await expectRolledBack(() => db.query('select public.ai_company_logo_owner($1,$2)', [request,application]), '42501')
      await db.exec('reset role; set role service_role')
      const connection = (await db.query<{ id: string }>(
        "insert into public.ai_connections(owner_id,client_id) values($1,'test-client') returning id", [owner],
      )).rows[0].id
      const attach = (imageId: string, size = 16) => db.query(
        "select public.ai_attach_company_logo($1,$2,$3,'image/png',$4,repeat('a',64)) as attached",
        [connection,application,imageId,size],
      )
      const target = () => db.query('select public.ai_company_logo_owner($1,$2) as owner',[connection,application])
      expect((await target()).rows).toEqual([{owner}])
      expect((await attach(request)).rows).toEqual([{attached:false}])
      await db.exec('reset role')
      for (const id of [request,other]) {
        await db.query("insert into storage.objects values('next-role-files',$1,$2)",
          [owner + '/' + id,JSON.stringify({size:16,mimetype:'image/png'})])
      }
      await db.exec('set role service_role')
      expect((await attach(request,20)).rows).toEqual([{attached:false}])
      expect((await attach(request)).rows).toEqual([{attached:true}])
      expect((await attach(other)).rows).toEqual([{attached:false}])
      expect((await target()).rows).toEqual([{owner:null}])
      await asActor('authenticated', owner)
      expect((await db.query('select public.workspace_logo($1) as logo',[application])).rows).toEqual([{logo:owner+'/'+request}])
    } finally {
      await db.exec('rollback; reset role')
    }
  })

  it('claims each AI deadline once and drops subscriptions when the owner disconnects', async () => {
    const subscription = 'sub_'+'a'.repeat(64)
    await db.exec('begin')
    try {
      await asActor('authenticated',owner)
      const application = (await create(request)).rows[0].id
      await db.exec('reset role')
      await db.query("update public.applications set deadline_at=now()+interval '3 hours' where id=$1",[application])
      await db.exec('set role service_role')
      const connection = (await db.query<{id:string}>(
        "insert into public.ai_connections(owner_id,client_id) values($1,'test-client') returning id",[owner])).rows[0].id
      const match = await db.query("select public.ai_deadline_candidates($1,current_date+1) as data",[connection])
      expect(match.rows[0]).toMatchObject({data:[{id:application,company_name:'합성회사'}]})
      await db.query("select public.ai_save_deadline_subscription($1,$2,'https://callback.example','synthetic',now()+interval '1 day')",
        [subscription,connection])
      const claim = () => db.query("select public.ai_claim_deadline_event($1,'evt_synthetic') as claimed",[subscription])
      expect((await claim()).rows).toEqual([{claimed:true}])
      expect((await claim()).rows).toEqual([{claimed:false}])
      await db.query("update public.ai_deadline_deliveries set sent_at=now() where subscription_id=$1 and event_id='evt_synthetic'",[subscription])
      await asActor('authenticated',owner)
      await expectRolledBack(() => db.query('select * from public.ai_deadline_subscriptions'),'42501')
      await db.query('select public.workspace_ai_disconnect()')
      await db.exec('reset role; set role service_role')
      expect((await claim()).rows).toEqual([{claimed:false}])
    } finally {
      await db.exec('reset role; rollback')
    }
  })

  it('restricts calendar tokens and OAuth state to the service role and serializes sync work', async () => {
    for (const role of ['authenticated', 'anon'] as const) {
      await asActor(role, owner)
      for (const table of ['calendar_connections', 'calendar_oauth_attempts', 'calendar_sync_leases']) {
        await expect(db.query('select * from public.' + table)).rejects.toMatchObject({ code: '42501' })
      }
      await expect(db.query('select public.acquire_calendar_sync_lease($1, $2)', [owner, request])).rejects.toMatchObject({ code: '42501' })
    }
    await db.exec('reset role; set role service_role')
    const lease = (value: string) => db.query('select public.acquire_calendar_sync_lease($1, $2) as locked', [owner, value])
    expect((await lease(request)).rows).toEqual([{ locked: true }])
    expect((await lease(other)).rows).toEqual([{ locked: false }])
    await db.query("update public.calendar_sync_leases set expires_at=now()-interval '1 second' where owner_id=$1", [owner])
    expect((await lease(other)).rows).toEqual([{ locked: true }])
    await db.exec('reset role')
  })

  it('saves submission date and checklist names with the edit, or rolls back the entire change', async () => {
    await db.exec('begin')
    try {
      const expectRejected = async (run: () => Promise<unknown>, code: string) => {
        await db.exec('savepoint expected_error')
        try { await expect(run()).rejects.toMatchObject({code}) }
        finally { await db.exec('rollback to savepoint expected_error; release savepoint expected_error') }
      }
      await asActor('authenticated',owner)
      const {rows:[{id}]} = await create('cae34f62-a412-44f7-935a-1d692c9b1fc0','합성 편집 회사')
      const summary = () => db.query<{ value:{title:string|null;submitted_on:string|null;revision:number;checklist:{id:string;label:string}[]} }>(
        'select public.workspace_detail($1) as value',[id]).then((result) => result.rows[0]!.value)
      const before = await summary()
      const item = before.checklist[0]!
      const otherApp = (await create('cae34f62-a412-44f7-935a-1d692c9b1fc1','별도 합성 회사')).rows[0]!.id
      const otherItem = (await db.query<{id:string}>('select id from public.checklist_items where application_id=$1 limit 1',[otherApp])).rows[0]!.id
      const write = (revision: number, checklistId: string) => db.query(
        'select public.workspace_edit_application($1,$2,$3,$4,$5) as revision',
        [id,revision,{company_name:'합성 편집 회사',title:'합성 수정 제목'},'2026-12-14',JSON.stringify([{id:checklistId,label:'합성 수정 항목'}])])
      await expectRejected(() => write(before.revision,otherItem),'P0002')
      expect(await summary()).toEqual(before)
      await write(before.revision,item.id)
      const after = await summary()
      expect(after).toMatchObject({title:'합성 수정 제목',submitted_on:'2026-12-14'})
      expect(after.checklist).toContainEqual(expect.objectContaining({id:item.id,label:'합성 수정 항목'}))
      await expectRejected(() => write(before.revision,item.id),'40001')
      await asActor('authenticated',other)
      await expectRejected(() => write(after.revision,item.id),'42501')
      await asActor('anon')
      await expectRejected(() => write(after.revision,item.id),'42501')
    } finally {
      await db.exec('rollback')
    }
  })

  it('stores exact checklist permutations together with label and date changes', async () => {
    await db.exec('begin')
    try {
      const expectRejected = async (run: () => Promise<unknown>, code: string) => {
        await db.exec('savepoint expected_error')
        try { await expect(run()).rejects.toMatchObject({code}) }
        finally { await db.exec('rollback to savepoint expected_error; release savepoint expected_error') }
      }
      await asActor('authenticated',owner)
      const {rows:[{id}]} = await create('d7f7f7f3-25ff-43b5-82a9-f96b65739a0f','합성 순서 회사')
      const otherApp = await create('b4948f77-977b-4d02-a953-5cee630baa6d','합성 다른 공고')
      type Row = {title:string|null;submitted_on:string|null;revision:number;checklist:{id:string;stage_id:string|null;section:string;label:string;checked:boolean}[]}
      const read = async (appId: string) => (await db.query<{row:Row}>(
        'select public.workspace_detail($1) row',[appId],
      )).rows[0].row
      const before = await read(id)
      const first = before.checklist[0].id
      await db.query("select public.workspace_change('save_checklist',$1,$2,$3)",[id,before.revision,{id:first,checked:true}])
      const checked = await read(id)
      const original = checked.checklist.map((item) => item.id)
      const foreign = (await read(otherApp.rows[0].id)).checklist[0].id
      const write = (rev: number, orders: string[][]) => db.query(
        'select public.workspace_edit_application($1,$2,$3,$4,$5,$6)',
        [id,rev,{company_name:'합성 순서 회사',title:'새 공고명'},'2026-12-14',JSON.stringify([{id:first,label:'이름도 변경'}]),JSON.stringify(orders)],
      )
      await expectRejected(() => write(checked.revision,[[...original.slice(0,2),foreign]]),'22023')
      await expectRejected(() => write(checked.revision,[[original[0],original[0],original[2]]]),'22023')
      await expectRejected(() => write(checked.revision,[original.slice(0,2)]),'22023')
      expect(await read(id)).toEqual(checked)

      const reversed = [...original].reverse()
      await write(checked.revision,[reversed])
      const saved = await read(id)
      expect(saved).toMatchObject({title:'새 공고명',submitted_on:'2026-12-14'})
      expect(saved.checklist.map((item) => item.id)).toEqual(reversed)
      expect(saved.checklist.at(-1)).toMatchObject({id:first,label:'이름도 변경',checked:true})
      await expectRejected(() => write(checked.revision,[original]),'40001')

      await db.query("select public.workspace_change('save_stage',$1,$2,$3)",[id,saved.revision,{kind:'interview_1'}])
      const withStage = await read(id)
      const prepare = withStage.checklist.filter((item) => item.section==='prepare').map((item) => item.id)
      const reflect = withStage.checklist.find((item) => item.section==='reflect')!.id
      await expectRejected(() => write(withStage.revision,[[prepare[0],reflect]]),'22023')
      await asActor('authenticated',other)
      await expectRejected(() => write(withStage.revision,[prepare]),'42501')
      await asActor('anon')
      await expectRejected(() => write(withStage.revision,[prepare]),'42501')
      await asActor('authenticated',owner)
      await write(withStage.revision,[original,[...prepare].reverse()])
      const both = await read(id)
      expect(both.checklist.filter((item) => item.section==='prepare').map((item) => item.id)).toEqual([...prepare].reverse())
      expect(both.checklist.filter((item) => item.section==='reflect').map((item) => item.id)).toEqual([reflect])
      expect(both.checklist.filter((item) => item.section==='application').map((item) => item.id)).toEqual(original)
    } finally {
      await db.exec('rollback')
    }
  })

  it('deletes selected checklist items only as part of a valid application edit', async () => {
    await db.exec('begin')
    try {
      await asActor('authenticated',owner)
      const {rows:[{id}]} = await create('85dfacb9-e591-4b60-ac31-a2d75909536b','합성 체크리스트 편집')
      const read = () => db.query<{value:{revision:number;title:string|null;checklist:{id:string}[]}}>(
        'select public.workspace_detail($1) as value',[id]).then(result => result.rows[0]!.value)
      const before = await read()
      const [first, second, third] = before.checklist.map(item => item.id)
      const write = (ids: string[]) => db.query(
        'select public.workspace_edit_application($1,$2,$3,null,$4,$5,$6)',
        [id,before.revision,{company_name:'합성 체크리스트 편집',title:'합성 변경'},'[]',
          JSON.stringify([[third,second,first]]),JSON.stringify(ids)])
      await expectRolledBack(() => write([first,request]),'22023')
      expect(await read()).toMatchObject(before)
      await write([second])
      const after = await read()
      expect(after).toMatchObject({revision:before.revision+1,title:'합성 변경'})
      expect(after.checklist.map(item => item.id)).toEqual([third,first])
      await expectRolledBack(() => write([first]),'40001')
    } finally { await db.exec('rollback; reset role') }
  })

  it('registers and links a first external version atomically and reuses a retried request', async () => {
    await db.exec('begin')
    try {
      await asActor('authenticated',owner)
      const {rows:[{id}]} = await create('5b142097-42db-4f5c-92e7-4d1f3af8978b','합성 제출 링크')
      const docId = '6843109a-da08-4edc-b424-529217c1301c'
      const payload = {document_id:docId,name:'합성 링크 자료',kind:'portfolio',external_url:'https://example.org/portfolio',application_id:id}
      const register = (data: object) => db.query<{value:{id:string}}>('select public.workspace_attach_document_link($1) value',[data])
      const count = async () => (await db.query('select id from public.documents where id=$1',[docId])).rows.length
      await expectRolledBack(() => register({...payload,revision:0}),'40001')
      expect(await count()).toBe(0)
      const result = await register({...payload,revision:1})
      expect((await register({...payload,revision:1})).rows).toEqual(result.rows)
      expect(await count()).toBe(1)
      expect(await db.query('select version_id from public.submissions where application_id=$1',[id])).toMatchObject({
        rows:[{version_id:result.rows[0]!.value.id}],
      })
      await expectRolledBack(() => register({...payload,external_url:'https://example.org/another',revision:2}),'22023')
      await asActor('authenticated',other)
      await expect(register({...payload,revision:2})).rejects.toMatchObject({code:'42501'})
    } finally { await db.exec('rollback; reset role') }
  })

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

describe('local workspace', () => {
  const mutate = (app: string, revision: number, op: string, payload: object) =>
    db.query<{ rev:number }>('select public.workspace_change($1,$2,$3,$4) rev',[op,app,revision,JSON.stringify(payload)])
  const asset = (op: string, payload: object) =>
    db.query<{ value:{id:string;storage_key?:string} }>('select public.workspace_document_change($1,$2) value',[op,JSON.stringify(payload)])
  it('filters civil dates by exclusive bounds and protects schedule data by owner', async () => {
    await asActor('authenticated',owner)
    const { rows:[{id}] } = await create(crypto.randomUUID(),'일정 범위 테스트')
    await mutate(id,1,'edit',{company_name:'일정 범위 테스트',deadline_at:'2026-12-31T15:00:00Z'})
    const schedule = (start: string, end: string) => db.query<{value:{events:unknown[]}}>(
      'select public.workspace_schedule($1,$2) value',[start,end])
    expect((await schedule('2026-12-31','2027-01-01')).rows[0]?.value.events)
      .not.toContainEqual(expect.objectContaining({application_id:id}))
    const event = { event_id:id,application_id:id,event_on:'2027-01-01',kind:'deadline',ends_at:null }
    expect((await schedule('2026-12-01','2027-01-12')).rows[0]?.value.events)
      .toContainEqual(expect.objectContaining(event))
    await mutate(id,2,'record_submission',{submitted_on:'2026-12-31'})
    await mutate(id,3,'save_stage',{kind:'interview_1',activity:'planned',starts_at:'2027-01-01T15:00:00Z',ends_at:'2027-01-01T16:00:00Z'})
    expect((await schedule('2027-01-02','2027-01-03')).rows[0]?.value.events)
      .toContainEqual(expect.objectContaining({application_id:id,event_on:'2027-01-02',kind:'interview_1',ends_at:expect.any(String)}))
    await expect(schedule('2026-12-01','2027-01-13')).rejects.toMatchObject({code:'22023'})
    await asActor('authenticated',other)
    expect((await schedule('2027-01-01','2027-01-03')).rows[0]?.value.events).toEqual([])
    await asActor('anon')
    await expect(schedule('2027-01-01','2027-01-03')).rejects.toMatchObject({code:'42501'})
  })

  it('edits and archives without overwriting a newer revision, and aggregates attempts', async () => {
    await asActor('authenticated',owner)
    const { rows:[{id}] } = await create(crypto.randomUUID(),'워크스페이스 테스트')
    expect((await mutate(id,1,'edit',{
      company_name:'워크스페이스 테스트',deadline_on:'2026-12-31',role:'프론트엔드',region:'대구광역시',
    })).rows[0]?.rev).toBe(2)
    await expect(mutate(id,1,'set_archive',{archived:true})).rejects.toMatchObject({code:'40001'})
    const calendar = await db.query<{value:{events:{application_id:string;kind:string}[]}}>(
      "select public.workspace_agenda('2026-12-28') value")
    expect(calendar.rows[0]?.value.events).toContainEqual(expect.objectContaining({application_id:id,kind:'deadline'}))
    await mutate(id,2,'record_submission',{submitted_on:'2026-12-28'})
    await mutate(id,3,'save_stage',{kind:'interview_2',activity:'completed',result:'fail',decided_on:'2026-12-29',planned_on:'2026-12-29'})
    await mutate(id,4,'save_stage',{kind:'interview_2',activity:'waiting'})
    const row = await db.query<{ value:{stages:{id:string}[];checklist:{section:string}[]} }>('select public.workspace_detail($1) value',[id])
    expect(row.rows[0]?.value.checklist.filter((i)=>i.section==='prepare')).toHaveLength(4)
    const stage = row.rows[0]?.value.stages[0]?.id
    await mutate(id,5,'save_question',{stage_id:stage,kind:'actual',question:'합성 면접 질문'})
    await mutate(id,6,'set_outcome',{decision:'pass',disposition:'declined',decision_on:'2026-12-30'})
    await mutate(id,7,'set_archive',{archived:true})
    const insight = await db.query<{value:{overall:object; stages:object[]}}>(
      "select public.workspace_insights('2026-12-28','2026-12-31') value")
    expect(insight.rows[0]?.value.overall).toMatchObject({passed:1,failed:0})
    expect(insight.rows[0]?.value.stages).toContainEqual(expect.objectContaining({kind:'interview_2',passed:0,failed:1,pending:0}))
    expect((await db.query('select public.workspace_list(null,true) value')).rows[0]).toMatchObject({value:[{id,status:'declined'}]})
    await asActor('authenticated',other)
    await expect(mutate(id,8,'set_archive',{archived:false})).rejects.toMatchObject({code:'42501'})
    expect((await db.query('select public.workspace_detail($1) value',[id])).rows[0]).toEqual({value:null})
  })
  it('atomically creates and links a new PDF, without empty documents on failure', async () => {
    const attach = (payload: object) => db.query<{value:{id:string}}>('select public.workspace_attach_pdf($1) value',[JSON.stringify(payload)])
    const docsNamed = async () => (await db.query<{ n:number }>(
      "select count(*)::integer n from public.documents where name='합성 직접 첨부'")).rows[0].n
    await asActor('authenticated',owner)
    const { rows:[{id}] } = await create(crypto.randomUUID(),'직접 첨부 테스트')
    const blob = (await asset('reserve',{purpose:'pdf',filename:'synthetic.pdf',size:10,mime:'application/pdf',sha256:'a'.repeat(64)})).rows[0].value
    const payload = {blob_id:blob.id,name:'합성 직접 첨부',kind:'resume',application_id:id,revision:1}
    await expect(attach(payload)).rejects.toMatchObject({code:'22023'})
    expect(await docsNamed()).toBe(0)
    await db.query("insert into storage.objects values('next-role-files',$1,$2)",[blob.storage_key,JSON.stringify({size:10,mimetype:'application/pdf'})])
    await expect(attach({...payload,revision:2})).rejects.toMatchObject({code:'40001'})
    expect(await docsNamed()).toBe(0)
    const attached = await attach(payload)
    expect(await attach(payload)).toEqual(attached)
    expect(await docsNamed()).toBe(1)
    const version = attached.rows[0].value.id
    expect((await db.query('select 1 from public.submissions where application_id=$1 and version_id=$2',[id,version])).rows).toHaveLength(1)
    await asActor('authenticated',other)
    await expect(attach(payload)).rejects.toMatchObject({code:'42501'})
  })

  it('requires an uploaded private reservation and preserves submitted versions', async () => {
    await asActor('authenticated',owner)
    const {rows:[{id}]} = await create(crypto.randomUUID(),'첨부 테스트')
    const doc = (await asset('create_document',{name:'합성 이력서',kind:'resume'})).rows[0].value.id
    const blob = (await asset('reserve',{purpose:'pdf',filename:'synthetic.pdf',size:10,mime:'application/pdf',sha256:'a'.repeat(64)})).rows[0].value
    await expect(asset('finish_pdf',{document_id:doc,blob_id:blob.id})).rejects.toMatchObject({code:'22023'})
    await asActor('authenticated',other)
    await expect(db.query("insert into storage.objects values('next-role-files',$1,$2)",[blob.storage_key,JSON.stringify({size:10,mimetype:'application/pdf'})])).rejects.toMatchObject({code:'42501'})
    await asActor('authenticated',owner)
    await db.query("insert into storage.objects values('next-role-files',$1,$2)",[blob.storage_key,JSON.stringify({size:10,mimetype:'application/pdf'})])
    const version = (await asset('finish_pdf',{document_id:doc,blob_id:blob.id})).rows[0].value.id
    expect((await asset('finish_pdf',{document_id:doc,blob_id:blob.id})).rows[0].value.id).toBe(version)
    await asset('link',{application_id:id,revision:1,version_id:version})
    await asset('add_link',{document_id:doc,external_url:'https://example.com/portfolio'})
    const result = await db.query<{value:{submissions:{version_id:string}[];versions:{id:string;version_no:number}[]}}>('select public.workspace_documents() value')
    expect(result.rows[0].value.submissions).toContainEqual(expect.objectContaining({version_id:version}))
    expect(result.rows[0].value.versions).toContainEqual(expect.objectContaining({id:version,version_no:1}))
    await asActor('authenticated',other)
    expect((await db.query('select name from storage.objects')).rows).toHaveLength(0)
    expect((await db.query('select public.workspace_export() value')).rows[0]).toEqual({value:null})
  })
})

const sourceA = '754926fd-9d70-4f4c-84b7-e01cec31d3c4'
const sourceB = '5aa4094e-9c22-4fd5-bdf7-0e19ee8d709c'
type ImportResult = {
  preview: string
  rows: {source_id: string; status: string; reason: string | null; changes: unknown[]}[]
  applied: {source_id: string; status: string; application_id: string}[]
}
const importBatch = async (entries: object[], preview?: string, selected?: string[]) => {
  const response = await db.query<{ result: ImportResult }>(
    'select public.workspace_application_import($1::jsonb,$2,$3::uuid[]) result',
    [JSON.stringify(entries),preview ?? null,selected ?? null],
  )
  return response.rows[0].result
}
const onePosting = {
  source_id:sourceA,
  fields:{company_name:'합성 일괄 가져오기 회사',posting_url:'https://example.com/import-batch-one',role:'프론트엔드',submitted_on:'2026-12-03'},
  checklist:[{label:'합성 준비 항목',checked:true}],
  stages:[{kind:'interview_1',activity:'planned',planned_on:'2026-12-17'}],
}
describe('owner batch application import', () => {
  it('denies non-owners and only writes selected records after preview', async () => {
    const another = {source_id:sourceB,fields:{company_name:'선택 안 한 합성 회사',posting_url:'https://example.com/import-batch-two'}}
    await asActor('authenticated',other)
    await expect(importBatch([onePosting])).rejects.toMatchObject({code:'42501'})
    await asActor('anon')
    await expect(importBatch([onePosting])).rejects.toMatchObject({code:'42501'})
    await asActor('authenticated',owner)
    const {preview,rows} = await importBatch([onePosting,another])
    expect(rows.map((row) => row.status)).toEqual(['create','create'])
    expect((await db.query('select 1 from public.applications where posting_url=$1',[onePosting.fields.posting_url])).rows).toHaveLength(0)
    const result = await importBatch([onePosting,another],preview,[sourceA])
    expect(result.applied).toHaveLength(1)
    const id = result.applied[0].application_id
    const detail = (await db.query('select public.workspace_detail($1) as detail',[id])).rows[0]
    expect(detail).toMatchObject({detail:{role:'프론트엔드',submitted_on:'2026-12-03',
      checklist:expect.arrayContaining([expect.objectContaining({label:'합성 준비 항목',checked:true}),expect.objectContaining({label:'예상 질문 정리'})]),
      stages:[{kind:'interview_1',planned_on:'2026-12-17'}]}})
    expect((await importBatch([onePosting,another])).rows.map((row) => row.status)).toEqual(['duplicate','create'])
    await expect(importBatch([onePosting,another],preview,[sourceA])).rejects.toMatchObject({code:'40001'})
  })

  it('previews explicit edits without replacing checklist data and disallows stale reviews', async () => {
    await asActor('authenticated',owner)
    const edited = {...onePosting,fields:{...onePosting.fields,role:'웹 개발',title:'가져온 공고명'},
      checklist:[{label:'기존 체크리스트를 덮으면 안 됨',checked:false}]}
    const {preview,rows} = await importBatch([edited])
    expect(rows[0]).toMatchObject({status:'update',changes:[
      {field:'role',before:'프론트엔드',after:'웹 개발'},{field:'title',before:null,after:'가져온 공고명'},
    ]})
    const result = await importBatch([edited],preview,[sourceA])
    const id = result.applied[0].application_id
    let detail = (await db.query('select public.workspace_detail($1) as detail',[id])).rows[0]
    expect(detail).toMatchObject({detail:{title:'가져온 공고명',checklist:expect.arrayContaining([expect.objectContaining({label:'합성 준비 항목'})])}})
    const proposed = {...edited,fields:{...edited.fields,title:'검토 뒤 달라진 공고명'}}
    const reviewed = await importBatch([proposed])
    const revision = (await db.query<{revision: number}>('select revision from public.applications where id=$1',[id])).rows[0].revision
    await db.query('select public.workspace_change($1,$2,$3,$4)', ['set_archive',id,revision,{archived:true}])
    await expect(importBatch([proposed],reviewed.preview,[sourceA])).rejects.toMatchObject({code:'40001'})
    detail = (await db.query('select public.workspace_detail($1) as detail',[id])).rows[0]
    expect(detail).toMatchObject({detail:{title:'가져온 공고명'}})
  })

  it('blocks ambiguous duplicates and rolls the entire write back on invalid related data', async () => {
    await asActor('authenticated',owner)
    const first = {source_id:sourceA,fields:{company_name:'중복 합성 회사',posting_url:'https://example.com/batch-conflict'}}
    const second = {source_id:sourceB,fields:{company_name:'중복 합성 회사',posting_url:'https://example.com/batch-conflict/'}}
    expect((await importBatch([{...first,source_id:'d05af749-ae36-4a7d-a457-b34a3f63de82'},second])).rows)
      .toEqual(expect.arrayContaining([expect.objectContaining({status:'review',reason:'batch_duplicate'})]))
    const valid = {source_id:'9fb2b682-9777-4c5a-9254-f0feaef2e444',fields:{company_name:'롤백 합성 회사',posting_url:'https://example.com/batch-rollback'}}
    const invalid = {...second,fields:{company_name:'실패 유도 합성 회사'},checklist:[{label:'',checked:false}]}
    const reviewing = await importBatch([valid,invalid])
    await expect(importBatch([valid,invalid],reviewing.preview,[valid.source_id,invalid.source_id])).rejects.toMatchObject({code:'23514'})
    expect((await db.query('select 1 from public.applications where posting_url=$1',[valid.fields.posting_url])).rows).toHaveLength(0)
    expect((await importBatch([valid])).rows[0].status).toBe('create')
  })
})

it('archives each Notion source once without publishing it as a submission', async () => {
  const archive = {
    document_id:'429b826e-6b52-44b2-aed1-4571450268c5',version_id:'6676c597-a600-45b2-91c8-b29abaab8294',
    name:'합성 Notion 참고 자료',markdown:'- [x] 합성 원문',
  }
  const run = async (entry:typeof archive,expected?:string) =>
    (await db.query<{result:{preview:string; rows:{status:string}[]; created:number}}>(
      'select public.workspace_notion_archive_import($1::jsonb,$2) result',[JSON.stringify([entry]),expected ?? null],
    )).rows[0].result
  await asActor('authenticated',other)
  await expect(run(archive)).rejects.toMatchObject({code:'42501'})
  await asActor('authenticated',owner)
  const ready = await run(archive)
  expect(ready.rows).toMatchObject([{status:'create'}])
  expect((await db.query('select id from public.documents where id=$1',[archive.document_id])).rows).toHaveLength(0)
  expect(await run(archive,ready.preview)).toEqual({created:1})
  const unchanged = await run(archive)
  expect(unchanged.rows).toMatchObject([{status:'duplicate'}])
  expect(await run(archive,unchanged.preview)).toEqual({created:0})
  expect((await run({...archive,markdown:'다른 합성 내용'})).rows).toMatchObject([{status:'review'}])
  const app = (await create(crypto.randomUUID(),'원문 연결 검증용 합성 공고')).rows[0].id
  await expect(db.query("select public.workspace_document_change('link',$1)",[
    {application_id:app,revision:1,version_id:archive.version_id},
  ])).rejects.toMatchObject({code:'23514'})
})


it('keeps imported text in the template workspace and preserves immutable versions across edits', async () => {
  await asActor('authenticated',owner)
  const docId = crypto.randomUUID()
  const archive = [{document_id:docId,version_id:crypto.randomUUID(),name:'합성 템플릿',markdown:'## 원문'}]
  const review = (await db.query<{data:{preview:string}}>('select public.workspace_notion_archive_import($1::jsonb) data', [JSON.stringify(archive)])).rows[0].data
  await db.query('select public.workspace_notion_archive_import($1::jsonb,$2)',[JSON.stringify(archive),review.preview])
  const listing = async () => (await db.query<{data:{id:string;name:string;version:number;body:string;archive_at:string|null}[]}>('select public.workspace_templates() data')).rows[0].data
  expect((await listing()).find(x => x.id===docId)).toMatchObject({version:1,body:'## 원문'})
  const documents = (await db.query<{data:{documents:{id:string}[]}}>('select public.workspace_documents() data')).rows[0].data
  expect(documents.documents.some(x => x.id===docId)).toBe(false)
  const change = (action:string,payload:object) => db.query('select public.workspace_template_change($1,$2::jsonb)',[action,JSON.stringify(payload)])
  await change('edit',{id:docId,version:1,name:'수정 템플릿',body:'- 새 항목'})
  expect((await listing()).find(x => x.id===docId)).toMatchObject({version:2,body:'- 새 항목',name:'수정 템플릿'})
  await expect(change('edit',{id:docId,version:1,name:'충돌',body:'덮어쓰기'})).rejects.toThrow('REVISION_CONFLICT')
  await expect(db.query('select public.workspace_document_change($1,$2::jsonb)',[
    'add_link',JSON.stringify({document_id:docId,external_url:'https://example.com'}),
  ])).rejects.toThrow('DOCUMENT_VERSION_KIND_MISMATCH')
  const history = await db.query<{source_markdown:string}>('select source_markdown from public.document_versions where document_id=$1 order by version_no',[docId])
  expect(history.rows.map(x => x.source_markdown)).toEqual(['## 원문','- 새 항목'])
  await change('archive',{id:docId})
  expect((await listing()).find(x => x.id===docId)?.archive_at).not.toBeNull()
  await change('restore',{id:docId})
  expect((await listing()).find(x => x.id===docId)?.archive_at).toBeNull()
  await asActor('authenticated',other)
  expect(await listing()).toEqual([])
  await expect(change('archive',{id:docId})).rejects.toThrow('ACCESS_DENIED')
})
