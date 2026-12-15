import { Resolver } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'

const limit = 1024 * 1024
const pngHeader = Buffer.from([137,80,78,71,13,10,26,10])
const jpegHeader = Buffer.from([255,216,255])

export const rasterMime = (bytes: Buffer) => {
  if (bytes.length < 8 || bytes.length > limit) return null
  if (bytes.subarray(0,8).equals(pngHeader)) return 'image/png'
  if (bytes.subarray(0,3).equals(jpegHeader)) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('latin1',0,4) === 'RIFF' &&
    bytes.toString('latin1',8,12) === 'WEBP') return 'image/webp'
  return null
}

export const readPublicImage = async (source: string) => {
  const url = new URL(source)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
      !url.hostname.includes('.') || isIP(url.hostname)) throw new Error('Invalid image URL')
  const addresses = await new Resolver({ timeout: 1800, tries: 1 }).resolve4(url.hostname)
  if (!addresses.length || addresses.some(address => ipaddr.parse(address).range() !== 'unicast')) {
    throw new Error('Invalid image address')
  }
  // Use the validated IP for the connection and retain the original HTTPS hostname for TLS.
  return await new Promise<{ bytes: Buffer; mime: NonNullable<ReturnType<typeof rasterMime>> }>((resolve, reject) => {
    const req = request(url, {
      method: 'GET', family: 4, agent: false,
      lookup: (_hostname, _options, callback) => callback(null, addresses[0], 4),
      signal: AbortSignal.timeout(3500),
      headers: { Accept: 'image/png, image/jpeg, image/webp' },
    }, response => {
      const contentType = response.headers['content-type']?.split(';',1)[0].trim().toLowerCase()
      const supported = contentType === 'image/png' || contentType === 'image/jpeg' || contentType === 'image/webp'
      if (response.statusCode !== 200 || !supported || Number(response.headers['content-length']) > limit) {
        response.destroy()
        reject(new Error('Unsupported image response'))
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      response.on('error', reject)
      response.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > limit) {
          response.destroy(new Error('Image exceeds size limit'))
          return
        }
        chunks.push(chunk)
      })
      response.on('end', () => {
        const bytes = Buffer.concat(chunks)
        const mime = rasterMime(bytes)
        if (!mime || mime !== contentType) reject(new Error('Image type did not match'))
        else resolve({ bytes, mime })
      })
    })
    req.on('error', reject)
    req.end()
  })
}
