import { createClient } from '@supabase/supabase-js'
import { Client } from 'pg'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { backupManifest } from '../features/workspace/data'
import { sealBackup } from '../features/workspace/backup-crypto'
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
    const entries = [{source_id:crypto.randomUUID(),fields:{company_name:'합성 웹 가져오기',posting_url:'https://example.com/api-import'}}]
    const importReview = await firstClient.rpc('workspace_application_import',{entries})
    expect(importReview.error).toBeNull()
    expect(importReview.data.rows).toMatchObject([{status:'create'}])
    expect((await stranger.rpc('workspace_application_import',{entries})).error?.code).toBe('42501')
    const added = await firstClient.rpc('workspace_application_import',{
      entries,expected_preview:importReview.data.preview,selected_ids:[entries[0].source_id],
    })
    expect(added.error).toBeNull()
    const addedId = added.data.applied[0].application_id
    const imported = await second.get(addedId)
    expect(imported?.company_name).toBe('합성 웹 가져오기')
    const reversed = imported!.checklist.map((item) => item.id).reverse()
    const changedOrder = await firstClient.rpc('workspace_edit_application',{
      target_id:addedId,expected_revision:imported!.revision,fields:{company_name:'합성 웹 가져오기'},
      submission_date:null,checklist_labels:[],checklist_orders:[reversed],
    })
    expect(changedOrder.error).toBeNull()
    expect((await second.get(addedId))?.checklist.map((item) => item.id)).toEqual(reversed)
    expect((await secondClient.rpc('workspace_application_import',{entries})).data.rows).toMatchObject([{status:'duplicate'}])
    const saved = await firstClient.rpc('workspace_change',{operation:'edit',application_id:id,expected_revision:1,payload:{company_name:form.companyName,region:'대구광역시',deadline_on:'2026-12-31'}})
    expect(saved.error).toBeNull()
    expect(saved.data).toBe(2)
    expect((await secondClient.rpc('workspace_detail',{target_id:id})).data).toMatchObject({region:'대구광역시',revision:2})
    const range = { range_start:'2026-12-28',range_end:'2027-01-04' }
    const schedule = await secondClient.rpc('workspace_schedule',range)
    expect(schedule.error).toBeNull()
    expect(schedule.data.events).toMatchObject([{ application_id:id,event_on:'2026-12-31',kind:'deadline' }])
    const strangerSchedule = await stranger.rpc('workspace_schedule',range)
    expect(strangerSchedule.error).toBeNull()
    expect(strangerSchedule.data).toEqual({ events:[],upcoming:[] })
    expect((await user().rpc('workspace_schedule',range)).error).not.toBeNull()
    const pdf = '%PDF-1.4\n%%EOF'
    const asset = (operation: string,payload: object) => firstClient.rpc('workspace_document_change',{operation,payload})
    const doc = await asset('create_document',{name:'합성 이력서',kind:'resume'})
    expect(doc.error).toBeNull()
    const reserve = await asset('reserve',{purpose:'pdf',filename:'synthetic.pdf',size:pdf.length,mime:'application/pdf',sha256:createHash('sha256').update(pdf).digest('hex')})
    expect(reserve.error).toBeNull()
    files.push(reserve.data.storage_key)
    const file = reserve.data.storage_key
    expect((await stranger.storage.from('next-role-files').upload(file,new TextEncoder().encode(pdf).buffer,{contentType:'application/pdf'})).error).not.toBeNull()
    expect((await firstClient.storage.from('next-role-files').upload(file,new TextEncoder().encode(pdf).buffer,{contentType:'application/pdf'})).error).toBeNull()
    const version = await asset('finish_pdf',{document_id:doc.data.id,blob_id:reserve.data.id})
    expect(version.error).toBeNull()
    expect((await asset('link',{application_id:id,revision:2,version_id:version.data.id})).error).toBeNull()
    const downloaded = await secondClient.storage.from('next-role-files').download(file)
    expect(downloaded.error).toBeNull()
    expect(await downloaded.data?.text()).toBe(pdf)
    expect((await stranger.storage.from('next-role-files').download(file)).error).not.toBeNull()

    const logo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGPQybhDU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAFb1wEzOsupqAAAAAElFTkSuQmCC','base64')
    const logoHash = createHash('sha256').update(logo).digest('hex')
    const logoReserve = await asset('reserve',{purpose:'logo',filename:'synthetic-logo.png',size:logo.length,mime:'image/png',sha256:logoHash})
    expect(logoReserve.error).toBeNull()
    const logoKey = logoReserve.data.storage_key
    files.push(logoKey)
    const logoUpload = new Uint8Array(logo).buffer
    expect((await stranger.storage.from('next-role-files').upload(logoKey,logoUpload,{contentType:'image/png'})).error).not.toBeNull()
    expect((await firstClient.storage.from('next-role-files').upload(logoKey,logoUpload,{contentType:'image/png'})).error).toBeNull()
    expect((await asset('finish_logo',{application_id:id,revision:3,blob_id:logoReserve.data.id})).error).toBeNull()
    expect((await secondClient.rpc('workspace_logo',{target_id:id})).data).toBe(logoKey)
    const storedLogo = await secondClient.storage.from('next-role-files').download(logoKey)
    expect(storedLogo.error).toBeNull()
    expect(Buffer.from(await storedLogo.data!.arrayBuffer())).toEqual(logo)
    expect((await stranger.rpc('workspace_logo',{target_id:id})).data).toBeNull()
    expect((await stranger.storage.from('next-role-files').download(logoKey)).error).not.toBeNull()

    const exported = await firstClient.rpc('workspace_export')
    expect(exported.error).toBeNull()
    const archive = zipSync({
      'manifest.json':strToU8(JSON.stringify(backupManifest.parse(exported.data))),
      [`files/${file}`]:strToU8(pdf),
      [`files/${logoKey}`]:logo,
    })
    const passphrase = 'synthetic restore password'
    const tmp = await mkdtemp(join(tmpdir(),'next-role-restore-'))
    try {
      const path = join(tmp,'data.nrbackup')
      await writeFile(path,await sealBackup(new Uint8Array(archive),passphrase),{mode:0o600})
      const operations = await import(new URL('../../ops/restore-backup.mjs',import.meta.url).href)
      const backup = await operations.readBackup(path,passphrase)
      // The CLI refuses a non-empty target. Recreate the disposable owner with a new UUID.
      await expect(operations.restoreLocal(backup,process.env,owner.id)).rejects.toThrow('비어 있지')
      await cleanup()
      ids.splice(0)
      files.splice(0)
      const restoredOwner = await provision()
      await db.query('insert into private.app_owners(auth_user_id) values ($1)', [restoredOwner.id])
      await operations.restoreLocal(backup,process.env,restoredOwner.id)
      const restoredKey = `${restoredOwner.id}/${reserve.data.id}`
      const restoredLogoKey = `${restoredOwner.id}/${logoReserve.data.id}`
      files.push(restoredKey,restoredLogoKey)
      await operations.verifyLocal(backup,process.env,restoredOwner.id)
      const restoredClient = await claim(restoredOwner)
      expect((await restoredClient.rpc('workspace_detail',{target_id:id})).data).toMatchObject({region:'대구광역시'})
      expect(await (await restoredClient.storage.from('next-role-files').download(restoredKey)).data?.text()).toBe(pdf)
      expect((await restoredClient.rpc('workspace_logo',{target_id:id})).data).toBe(restoredLogoKey)
    } finally {
      await rm(tmp,{recursive:true,force:true})
    }
  } finally {
    try {
      await cleanup()
    } finally {
      await db.end()
    }
  }
}, 45_000)
