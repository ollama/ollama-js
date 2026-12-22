import { describe, expect, it, vi } from 'vitest'
import { Ollama as BrowserOllama } from '../src/browser'
import { Ollama as NodeOllama } from '../src/index'

describe.each([
  ['node', NodeOllama],
  ['browser', BrowserOllama],
] as const)('%s create', (_, Client) => {
  it('encodes binary message images without changing the original history', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{"status":"success"}'))
    const client = new Client({ fetch })
    const bytes = new Uint8Array([0, 255, 127, 128])
    const messages = [
      { role: 'system', content: 'Describe the images' },
      { role: 'user', content: 'First', images: [bytes] },
      { role: 'user', content: 'Second', images: ['AQID'] },
    ]

    await client.create({ model: 'example', from: 'gemma4', messages })

    const body = JSON.parse(fetch.mock.calls[0][1].body)
    expect(body.messages).toEqual([
      { role: 'system', content: 'Describe the images' },
      { role: 'user', content: 'First', images: ['AP9/gA=='] },
      { role: 'user', content: 'Second', images: ['AQID'] },
    ])
    expect(messages[1].images?.[0]).toBe(bytes)
  })
})
