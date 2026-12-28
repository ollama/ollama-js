import { describe, expect, it, vi } from 'vitest'
import { Ollama as NodeOllama } from '../src/index'
import { Ollama as BrowserOllama } from '../src/browser'

const chatResponse = {
  model: 'llava',
  created_at: new Date().toISOString(),
  message: { role: 'assistant', content: 'a cat' },
  done: true,
}

describe.each([
  ['node', NodeOllama],
  ['browser', BrowserOllama],
] as const)('%s image encoding', (_, Client) => {
  it.each([
    'data:image/png;base64,aGVsbG8=',
    'data:image/jpeg;charset=utf-8;base64,aGVsbG8=',
    'DATA:image/webp;BASE64,aGVsbG8=',
  ])('sends the base64 payload of data URI %s', async (dataUri) => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(chatResponse)))
    const client = new Client({ fetch })

    await client.chat({
      model: 'llava',
      messages: [{ role: 'user', content: 'describe', images: [dataUri] }],
    })

    const body = JSON.parse(fetch.mock.calls[0][1].body)
    expect(body.messages[0].images).toEqual(['aGVsbG8='])
  })

  it('sends data URI images in generate requests as base64', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(chatResponse)))
    const client = new Client({ fetch })

    await client.generate({
      model: 'llava',
      prompt: 'describe',
      images: ['data:image/png;base64,aGVsbG8=', 'aGVsbG8='],
    })

    const body = JSON.parse(fetch.mock.calls[0][1].body)
    expect(body.images).toEqual(['aGVsbG8=', 'aGVsbG8='])
  })
})
