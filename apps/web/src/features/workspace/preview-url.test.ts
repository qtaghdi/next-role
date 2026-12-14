import { expect, test } from 'vitest'
import { figmaEmbedUrl, previewUrl } from './preview-url'

test('preserves the Figma file and selected frame without unrelated query data', () => {
  const url = new URL('https://www.figma.com/file/ABCDE12345/Resume?node-id=12-34&t=abc')
  expect(figmaEmbedUrl(url)).toBe('https://embed.figma.com/design/ABCDE12345?embed-host=next-role&node-id=12-34')
})

test('preserves the prototype starting point', () => {
  const url = new URL('https://www.figma.com/proto/ABCDE12345?starting-point-node-id=12%3A34')
  expect(figmaEmbedUrl(url)).toBe('https://embed.figma.com/proto/ABCDE12345?embed-host=next-role&starting-point-node-id=12%3A34')
})

test('does not treat lookalike URLs or unrelated Figma routes as embeds', () => {
  for (const value of ['https://figma.example.test/design/A1','https://www.figma.com/community/file/A1',
    'http://www.figma.com/design/A1','https://www.figma.com:8080/design/A1']) {
    expect(figmaEmbedUrl(new URL(value))).toBeNull()
  }
  expect(previewUrl('file:///resume.pdf')).toBeNull()
  expect(previewUrl('https://name:password@example.test/')).toBeNull()
})
