import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { Ollama } from '../src/index'
import { parseJSON } from '../src/utils'

const lines = [
  '{"model":"m","message":{"role":"assistant","content":"Hel"},"done":false}\n',
  '{"model":"m","message":{"role":"assistant","content":"lo"},"done":false}\n',
  '{"model":"m","message":{"role":"assistant","content":""},"done":true}\n',
]

// Mimics node-fetch, whose response body is a Node.js stream rather than a
// WHATWG ReadableStream
const nodeFetch = (async () => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  headers: new Headers({ 'content-type': 'application/x-ndjson' }),
  body: Readable.from(lines.map((line) => Buffer.from(line))),
})) as unknown as typeof fetch

describe('async iterable response bodies', () => {
  it('parseJSON parses a Node.js stream', async () => {
    const parsed: unknown[] = []
    for await (const part of parseJSON(
      Readable.from([Buffer.from('{"a":1}\n{"b"'), Buffer.from(':2}\n')]),
    )) {
      parsed.push(part)
    }
    expect(parsed).toEqual([{ a: 1 }, { b: 2 }])
  })

  it('streams chat responses from a fetch whose body has no getReader', async () => {
    const client = new Ollama({ fetch: nodeFetch })
    const stream = await client.chat({ model: 'm', messages: [], stream: true })

    let content = ''
    for await (const part of stream) {
      content += part.message.content
    }
    expect(content).toBe('Hello')
  })
})
