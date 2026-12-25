import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Ollama as BrowserOllama } from '../src/browser'
import { Ollama as NodeOllama } from '../src/index'

const request = {
  model: 'test',
  messages: [{ role: 'user', content: 'hi' }],
  stream: true as const,
}
const part = { model: 'test', message: { role: 'assistant', content: 'x' }, done: false }

describe.each([
  ['node', NodeOllama],
  ['browser', BrowserOllama],
] as const)('%s: leaving a stream early', (_, Client) => {
  let server: http.Server
  let host: string
  let disconnected: ReturnType<typeof vi.fn>

  // Streams parts until the client disconnects, like a model that is still generating.
  beforeEach(async () => {
    const onDisconnect = vi.fn()
    disconnected = onDisconnect
    server = http.createServer((_, res) => {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
      const timer = setInterval(() => res.write(JSON.stringify(part) + '\n'), 5)
      res.on('close', () => {
        clearInterval(timer)
        onDisconnect()
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })

  it('closes the connection when the loop breaks', async () => {
    const client = new Client({ host })
    for await (const _ of await client.chat(request)) {
      break
    }
    await vi.waitFor(() => expect(disconnected).toHaveBeenCalledOnce())
    expect((client as any).ongoingStreamedRequests).toHaveLength(0)
  })

  it('closes the connection when the loop body throws', async () => {
    const client = new Client({ host })
    await expect(async () => {
      for await (const _ of await client.chat(request)) {
        throw new Error('consumer failed')
      }
    }).rejects.toThrow('consumer failed')
    await vi.waitFor(() => expect(disconnected).toHaveBeenCalledOnce())
    expect((client as any).ongoingStreamedRequests).toHaveLength(0)
  })

  it('leaves other streams of the client running', async () => {
    const client = new Client({ host })
    const other = (await client.chat(request))[Symbol.asyncIterator]()
    await other.next()
    for await (const _ of await client.chat(request)) {
      break
    }
    await vi.waitFor(() => expect(disconnected).toHaveBeenCalledOnce())
    expect((await other.next()).value).toEqual(part)
    expect((client as any).ongoingStreamedRequests).toHaveLength(1)
    await other.return(undefined)
  })
})

describe('streams that finished', () => {
  it.each([
    ['done', { ...part, done: true }],
    ['success', { status: 'success' }],
  ])('does not abort after the final %s message', async (_, last) => {
    let signal: AbortSignal | undefined
    const client = new BrowserOllama({
      fetch: async (_url, init) => {
        signal = init?.signal ?? undefined
        return new Response(JSON.stringify(last) + '\n')
      },
    })

    for await (const _ of await client.chat(request)) {
      // read to the end
    }
    for await (const _ of await client.chat(request)) {
      break
    }

    expect(signal?.aborted).toBe(false)
    expect((client as any).ongoingStreamedRequests).toHaveLength(0)
  })
})
