import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { Ollama } from '../src/index'

describe('OLLAMA_API_KEY is only sent to ollama.com', () => {
  let server: Server
  let port: number
  const received: IncomingHttpHeaders[] = []

  // Requests to ollama.com are answered locally; everything else goes to the local server.
  const fetchStub: typeof fetch = async (input, init) => {
    if (String(input).startsWith('https://ollama.com/')) {
      return new Response(JSON.stringify({ results: [] }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return fetch(input, init)
  }

  beforeAll(async () => {
    server = createServer((req, res) => {
      received.push(req.headers)
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ models: [] }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
  })

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
  })

  beforeEach(() => {
    received.length = 0
    vi.stubEnv('OLLAMA_API_KEY', 'secret-key')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('does not leak the key to the configured host after a web search', async () => {
    const headers = { 'X-Request-Source': 'app' }
    const ollama = new Ollama({
      host: `http://127.0.0.1:${port}`,
      headers,
      fetch: fetchStub,
    })

    await ollama.webSearch({ query: 'ollama' })
    await ollama.list()

    expect(received).toHaveLength(1)
    expect(received[0]['x-request-source']).toBe('app')
    expect(received[0].authorization).toBeUndefined()
    expect(headers).toEqual({ 'X-Request-Source': 'app' })
  })
})
