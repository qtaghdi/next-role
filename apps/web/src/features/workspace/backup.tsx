import type { SupabaseClient } from '@supabase/supabase-js'
import { zip, strToU8 } from 'fflate'
import { z } from 'zod'
import { useMutation } from '@tanstack/react-query'
import { Field,SaveForm } from './controls'
import { rpc,readText,today } from './data'
import { fileForExport, filenameForExport,fingerprint } from './documents'
import { sealBackup } from './backup-crypto'

const manifest = z.looseObject({
  schema_version:z.literal(1),
  blobs:z.array(z.object({storage_key:z.string().regex(/^[0-9a-f-]+\/[0-9a-f-]+$/),size:z.number().int(),sha256:z.string()})),
})
const archive = (files: Record<string,Uint8Array>) => new Promise<Uint8Array<ArrayBuffer>>((resolve,reject) =>
  zip(files,{level:3},(error,data) => error ? reject(error) : resolve(new Uint8Array(data))))
export const WorkspaceBackup = ({ client }: { client: SupabaseClient }) => {
  const exportData = useMutation({ mutationFn:async (form: FormData) => {
    const pass = readText(form,'password')
    if (pass.length < 12 || pass !== readText(form,'confirm')) throw new Error('12자 이상으로 입력하고 확인 값도 맞춰 주세요.')
    const snapshot = await rpc(client,'workspace_export',manifest,undefined)
    if (snapshot.blobs.reduce((sum,row) => sum+row.size,0) > 250*1024*1024) throw new Error('브라우저 내보내기는 250 MiB까지 지원해요. 더 큰 백업은 운영 도구를 사용하세요.')
    const entries: Record<string,Uint8Array> = { 'manifest.json': strToU8(JSON.stringify(snapshot)) }
    for (const row of snapshot.blobs) {
      const data = new Uint8Array(await (await fileForExport(client,row.storage_key)).arrayBuffer())
      if (data.length!==row.size || await fingerprint(data)!==row.sha256) throw new Error('첨부 파일의 체크섬이 달라 백업을 중단했어요.')
      entries[`files/${row.storage_key}`] = data
    }
    const encrypted=await sealBackup(await archive(entries),pass)
    await filenameForExport(new Blob([encrypted],{type:'application/octet-stream'}), `next-role-${today()}.nrbackup`)
  } })
  return <section className="max-w-xl space-y-3">
    <h2 className="text-xl font-semibold">데이터 백업</h2>
    <p>공고와 첨부 파일을 암호화해서 내보내요. 암호를 잊으면 열 수 없어요.</p>
    <SaveForm pending={exportData.isPending} error={exportData.error} text="암호화 백업 내려받기" onSubmit={(form) => exportData.mutate(form)}>
      <Field label="백업 암호" name="password" type="password" minLength={12} autoComplete="new-password" required />
      <Field label="백업 암호 확인" name="confirm" type="password" minLength={12} autoComplete="new-password" required />
    </SaveForm>
    {exportData.isSuccess && <p role="status">암호화 백업을 만들었어요.</p>}
  </section>
}
