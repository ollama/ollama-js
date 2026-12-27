import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Ollama } from '../src/index'

describe('credentials in the host URL', () => {
  let server: Server
  let port: number
  const received: { url?: string; headers: IncomingHttpHeaders }[] = []

  beforeAll(async () => {
    server = createServer((req, res) => {
      received.push({ url: req.url, headers: req.headers })
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ models: [] }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  })

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
  })

  it('sends them as a Basic Authorization header instead of in the URL', async () => {
    received.length = 0
    const ollama = new Ollama({ host: `http://user:p%40ss@127.0.0.1:${port}` })

    await expect(ollama.list()).resolves.toEqual({ models: [] })

    expect(received).toHaveLength(1)
    expect(received[0].url).toBe('/api/tags')
    expect(received[0].headers.authorization).toBe(
      `Basic ${Buffer.from('user:p@ss').toString('base64')}`,
    )
  })

  it('does not override an Authorization header set by the caller', async () => {
    received.length = 0
    const ollama = new Ollama({
      host: `http://user:pass@127.0.0.1:${port}`,
      headers: { Authorization: 'Bearer token' },
    })

    await ollama.list()

    expect(received[0].headers.authorization).toBe('Bearer token')
  })
})
