import { safeUrl } from './data'

export const previewUrl = (value: string | null) => {
  if (!value) return null
  try {
    return new URL(safeUrl(value))
  } catch {
    return null
  }
}

export const figmaEmbedUrl = (url: URL) => {
  if (url.protocol !== 'https:' || !['figma.com','www.figma.com','embed.figma.com'].includes(url.host)) return null
  const match = /^\/(design|file|proto)\/([a-zA-Z0-9]+)(?:\/|$)/.exec(url.pathname)
  if (!match) return null
  const [, kind, key] = match
  const embed = new URL(`https://embed.figma.com/${kind === 'file' ? 'design' : kind}/${key}`)
  embed.searchParams.set('embed-host','next-role')
  for (const name of ['node-id','starting-point-node-id','page-id']) {
    const value = url.searchParams.get(name)
    if (value && /^\d+[:-]\d+$/.test(value)) embed.searchParams.set(name,value)
  }
  return embed.href
}
