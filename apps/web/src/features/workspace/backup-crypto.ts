const magic = new TextEncoder().encode('NEXTROLE1')
const rounds = 600_000
const keyFor = async (password: string, salt: Uint8Array<ArrayBuffer>) => {
  const input = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:rounds},input,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}

export const sealBackup = async (data: Uint8Array<ArrayBuffer>, password: string) => {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const header = new Uint8Array(magic.length + salt.length + iv.length)
  header.set(magic); header.set(salt,magic.length); header.set(iv,magic.length+salt.length)
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name:'AES-GCM',iv,additionalData:header },await keyFor(password,salt),data))
  const output = new Uint8Array(header.length+encrypted.length)
  output.set(header); output.set(encrypted,header.length)
  return output
}
export const openBackup = async (data: Uint8Array<ArrayBuffer>, password: string) => {
  const boundary = magic.length+28
  if (data.length <= boundary+16 || !magic.every((byte,i) => data[i]===byte)) throw new Error('지원되는 백업 파일이 아니에요.')
  const header = data.slice(0,boundary)
  const salt = header.slice(magic.length,magic.length+16)
  const iv = header.slice(magic.length+16)
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:header},await keyFor(password,salt),data.slice(boundary)))
}
