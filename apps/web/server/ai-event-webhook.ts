import { createHmac } from 'node:crypto'
import { Resolver } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'

export const webhookSecret = (value: string) => {
  if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error('Invalid secret')
  const key = Buffer.from(value.slice(6), 'base64')
  if (key.length < 24 || key.length > 64 || key.toString('base64').replace(/=+$/, '') !== value.slice(6).replace(/=+$/, '')) {
    throw new Error('Invalid secret')
  }
  return key
}

export const callbackUrl = (raw: string) => {
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
      !url.hostname.includes('.') || isIP(url.hostname)) throw new Error('Invalid callback')
  return url
}

export const postWebhook = async (url: URL, subscription: string, id: string, secret: string, data: unknown) => {
  // Pin a public DNS result to the TLS connection and keep SNI on the callback hostname.
  const addresses = await new Resolver({ timeout: 1800, tries: 1 }).resolve4(url.hostname)
  if (!addresses.length || addresses.some(address => ipaddr.parse(address).range() !== 'unicast')) {
    throw new Error('Invalid callback address')
  }
  const body = JSON.stringify(data)
  const seconds = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', webhookSecret(secret)).update(id + '.' + seconds + '.' + body).digest('base64')
  return new Promise<string>((resolve, reject) => {
    const req = request(url, {
      method: 'POST', family: 4, agent: false,
      lookup: (_hostname, _options, callback) => callback(null, addresses[0], 4),
      signal: AbortSignal.timeout(3000),
      headers: {
        'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
        'webhook-id': id, 'webhook-timestamp': seconds, 'webhook-signature': 'v1,' + signature,
        'X-MCP-Subscription-Id': subscription,
      },
    }, (response) => {
      if (!response.statusCode || response.statusCode < 200 || response.statusCode > 299) {
        response.destroy()
        reject(new Error('Callback rejected'))
        return
      }
      let output = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => {
        output += chunk
        if (output.length > 4096) response.destroy(new Error('Callback too large'))
      })
      response.on('error', reject)
      response.on('end', () => resolve(output))
    })
    req.on('error', reject)
    req.end(body)
  })
}
