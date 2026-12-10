import { expect, it } from 'vitest'
import { openBackup, sealBackup } from './backup-crypto'
it('recovers a protected archive and rejects a wrong password or tampering',async () => {
  const plaintext = new TextEncoder().encode('synthetic snapshot and files')
  const sealed = await sealBackup(plaintext,'a synthetic passphrase')
  expect(await openBackup(sealed,'a synthetic passphrase')).toEqual(plaintext)
  await expect(openBackup(sealed,'a different passphrase')).rejects.toThrow()
  sealed[sealed.length-1] ^= 1
  await expect(openBackup(sealed,'a synthetic passphrase')).rejects.toThrow()
})
