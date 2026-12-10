import { expect, it } from 'vitest'
import { backupManifest } from './data'
import { openBackup, sealBackup } from './backup-crypto'
it('recovers a protected archive and rejects a wrong password or tampering',async () => {
  const plaintext = new TextEncoder().encode('synthetic snapshot and files')
  const sealed = await sealBackup(plaintext,'a synthetic passphrase')
  expect(await openBackup(sealed,'a synthetic passphrase')).toEqual(plaintext)
  await expect(openBackup(sealed,'a different passphrase')).rejects.toThrow()
  sealed[sealed.length-1] ^= 1
  await expect(openBackup(sealed,'a synthetic passphrase')).rejects.toThrow()
})

it('retains attachment metadata needed to restore the archive', () => {
  const blob = { id:'synthetic-id', storage_key:'abcdef/012345', size:10, sha256:'sha256', mime:'application/pdf',
    filename:'synthetic.pdf', purpose:'pdf', state:'complete' }
  expect(backupManifest.parse({schema_version:1,blobs:[blob]}).blobs[0]).toEqual(blob)
})
