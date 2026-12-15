import { expect, it } from 'vitest'
import { rasterMime, readPublicImage } from './public-image'

it('accepts supported raster signatures within the storage limit', () => {
  expect(rasterMime(Buffer.from([137,80,78,71,13,10,26,10]))).toBe('image/png')
  expect(rasterMime(Buffer.from([255,216,255,1,2,3,4,5]))).toBe('image/jpeg')
  expect(rasterMime(Buffer.from('RIFF0000WEBP'))).toBe('image/webp')
  expect(rasterMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
  expect(rasterMime(Buffer.concat([Buffer.from('RIFF0000WEBP'),Buffer.alloc(1024*1024)]))).toBeNull()
})

it('rejects unsupported URL forms before making a request', async () => {
  await expect(readPublicImage('http://example.com/logo.png')).rejects.toThrow('Invalid image URL')
  await expect(readPublicImage('https://user@example.com/logo.png')).rejects.toThrow('Invalid image URL')
  await expect(readPublicImage('https://127.0.0.1/logo.png')).rejects.toThrow('Invalid image URL')
})
