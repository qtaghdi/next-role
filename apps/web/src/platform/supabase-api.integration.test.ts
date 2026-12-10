import { createClient } from '@supabase/supabase-js'
import { Client } from 'pg'
import { expect, it } from 'vitest'
import { createGateway, ownerAccess } from './gateway'

it('opens the same row through two authenticated API clients and denies an unrelated account', async () => {
  const { API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL } = process.env
  if (!API_URL || !ANON_KEY || !SERVICE_ROLE_KEY || !DB_URL) throw new Error('Use the local Supabase test command')
  const api = new URL(API_URL)
  const database = new URL(DB_URL)
  if (api.hostname !== '127.0.0.1' || api.port !== '56321' || database.hostname !== '127.0.0.1' || database.port !== '56322') {
    throw new Error('Only the dedicated local Next Role Supabase stack is allowed')
  }
  const options = { auth: { persistSession: false, autoRefreshToken: false } }
  const admin = createClient(API_URL, SERVICE_ROLE_KEY, options)
  const user = () => createClient(API_URL, ANON_KEY, options)
  const db = new Client({ connectionString: DB_URL })
  const ids: string[] = []
  const files: string[] = []

  const cleanup = async () => {
    if (files.length) await admin.storage.from('next-role-files').remove(files)
    for (const id of ids) {
      for (const statement of [
        'delete from public.submissions where owner_id = $1',
        'delete from public.document_versions where owner_id = $1',
        'delete from public.documents where owner_id = $1',
        'delete from public.application_outcomes where owner_id = $1',
        'delete from public.interview_questions where owner_id = $1',
        'delete from private.mutation_requests where owner_id = $1',
        'delete from public.checklist_items where owner_id = $1',
        'delete from public.stages where owner_id = $1',
        'delete from public.applications where owner_id = $1',
        'delete from public.companies where owner_id = $1',
        'delete from public.blobs where owner_id = $1',
        'delete from private.app_owners where auth_user_id = $1',
      ]) await db.query(statement, [id])
      const { error } = await admin.auth.admin.deleteUser(id)
      if (error) throw new Error('Could not remove local test identity')
    }
  }

  await db.connect()
  try {
    const { rowCount } = await db.query('select 1 from private.app_owners')
    if (rowCount) throw new Error('Use an empty local stack without an existing application owner')
    const provision = async () => {
      const email = `${crypto.randomUUID()}@next-role.example`
      const password = crypto.randomUUID()
      const result = await admin.auth.admin.createUser({ email, password, email_confirm: true })
      const id = result.data.user?.id
      if (result.error || !id) throw new Error('Could not provision a local test identity')
      ids.push(id)
      return { email, password, id }
    }
    const owner = await provision()
    const outsider = await provision()
    const claim = async (identity: typeof owner) => {
      const client = user()
      const { error } = await client.auth.signInWithPassword({ email: identity.email, password: identity.password })
      expect(error).toBeNull()
      return client
    }

    await db.query('insert into private.app_owners(auth_user_id) values ($1)', [owner.id])
    const firstClient = await claim(owner)
    const secondClient = await claim(owner)
    const second = createGateway(secondClient)
    const stranger = await claim(outsider)
    expect(await ownerAccess(stranger)).toBe(false)
    expect(await ownerAccess(firstClient), "first client owner access").toBe(true)
    expect(await ownerAccess(secondClient), "second client owner access").toBe(true)
    const requestId = crypto.randomUUID()
    const form = { companyName: '합성회사', title: '프론트엔드', postingUrl: 'https://example.com/job' }
    const primaryCreate = await firstClient.rpc("application_create", { request_id: requestId, company_name: form.companyName, title: form.title, posting_url: form.postingUrl })
    expect(primaryCreate.error).toBeNull()
    const id = primaryCreate.data
    const replay = await second.create(form, requestId)
    expect(replay).toBe(id)
    expect(await second.get(id)).toMatchObject({ id, company_name: '합성회사', checklist: expect.any(Array) })
    expect((await second.get(id))?.checklist).toHaveLength(3)
    expect(await second.list()).toMatchObject([{ id }])
    expect(await createGateway(stranger).get(id)).toBeNull()
    await expect(createGateway(stranger).create(form, crypto.randomUUID())).rejects.toThrow('권한')
    expect((await user().rpc('application_list')).error).not.toBeNull()
    const saved = await firstClient.rpc('workspace_change',{operation:'edit',application_id:id,expected_revision:1,payload:{company_name:form.companyName,region:'대구광역시'}})
    expect(saved.error).toBeNull()
    expect(saved.data).toBe(2)
    expect((await secondClient.rpc('workspace_detail',{target_id:id})).data).toMatchObject({region:'대구광역시',revision:2})
    const pdf = '%PDF-1.4\n%%EOF'
    const asset = (operation: string,payload: object) => firstClient.rpc('workspace_document_change',{operation,payload})
    const doc = await asset('create_document',{name:'합성 이력서',kind:'resume'})
    expect(doc.error).toBeNull()
    const reserve = await asset('reserve',{purpose:'pdf',filename:'synthetic.pdf',size:pdf.length,mime:'application/pdf',sha256:'a'.repeat(64)})
    expect(reserve.error).toBeNull()
    files.push(reserve.data.storage_key)
    const file = reserve.data.storage_key
    expect((await stranger.storage.from('next-role-files').upload(file,new Blob([pdf]),{contentType:'application/pdf'})).error).not.toBeNull()
    expect((await firstClient.storage.from('next-role-files').upload(file,new Blob([pdf]),{contentType:'application/pdf'})).error).toBeNull()
    const version = await asset('finish_pdf',{document_id:doc.data.id,blob_id:reserve.data.id})
    expect(version.error).toBeNull()
    expect((await asset('link',{application_id:id,revision:2,version_id:version.data.id})).error).toBeNull()
    const downloaded = await secondClient.storage.from('next-role-files').download(file)
    expect(downloaded.error).toBeNull()
    expect(await downloaded.data?.text()).toBe(pdf)
    expect((await stranger.storage.from('next-role-files').download(file)).error).not.toBeNull()
  } finally {
    try {
      await cleanup()
    } finally {
      await db.end()
    }
  }
}, 25_000)
