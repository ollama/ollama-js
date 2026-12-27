import { describe, it, expect, vi } from 'vitest'
import { Ollama } from '../src/browser'
import type { ChatResponse, GenerateResponse } from '../src/interfaces'
import type { AbortableAsyncIterator } from '../src/browser'

describe('AbortableAsyncIterator type export', () => {
  it('should be importable from browser module', () => {
    const typeCheck = (_: AbortableAsyncIterator<ChatResponse> | null) => {}
    typeCheck(null)
    expect(true).toBe(true)
  })
})

describe('Ollama logprob request fields', () => {
  it('forwards logprob settings in generate requests', async () => {
    const client = new Ollama()
    const spy = vi
      .spyOn(client as any, 'processStreamableRequest')
      .mockResolvedValue({} as GenerateResponse)

    await client.generate({
      model: 'dummy',
      prompt: 'Hello',
      logprobs: true,
      top_logprobs: 5,
    })

    expect(spy).toHaveBeenCalledWith(
      'generate',
      expect.objectContaining({
        logprobs: true,
        top_logprobs: 5,
      }),
    )
  })

  it('forwards logprob settings in chat requests', async () => {
    const client = new Ollama()
    const spy = vi
      .spyOn(client as any, 'processStreamableRequest')
      .mockResolvedValue({} as ChatResponse)

    await client.chat({
      model: 'dummy',
      messages: [{ role: 'user', content: 'hi' }],
      logprobs: true,
      top_logprobs: 3,
    })

    expect(spy).toHaveBeenCalledWith(
      'chat',
      expect.objectContaining({
        logprobs: true,
        top_logprobs: 3,
      }),
    )
  })
})

describe('Ollama image generation request fields', () => {
  it('forwards image generation parameters in generate requests', async () => {
    const client = new Ollama()
    const spy = vi
      .spyOn(client as any, 'processStreamableRequest')
      .mockResolvedValue({} as GenerateResponse)

    await client.generate({
      model: 'dummy-image',
      prompt: 'a sunset over mountains',
      width: 1024,
      height: 768,
      steps: 20,
    })

    expect(spy).toHaveBeenCalledWith(
      'generate',
      expect.objectContaining({
        model: 'dummy-image',
        prompt: 'a sunset over mountains',
        width: 1024,
        height: 768,
        steps: 20,
      }),
    )
  })

  it('handles image generation response with image field', async () => {
    const mockResponse: GenerateResponse = {
      model: 'dummy-image',
      created_at: new Date(),
      done: true,
      done_reason: 'stop',
      context: [],
      total_duration: 1000,
      load_duration: 100,
      prompt_eval_count: 10,
      prompt_eval_duration: 50,
      eval_count: 0,
      eval_duration: 0,
      image: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    }

    const client = new Ollama()
    vi.spyOn(client as any, 'processStreamableRequest').mockResolvedValue(mockResponse)

    const response = await client.generate({
      model: 'dummy-image',
      prompt: 'a sunset',
    })

    expect(response.image).toBeDefined()
    expect(response.done).toBe(true)
  })

  it('handles streaming progress fields for image generation', async () => {
    const mockResponse: GenerateResponse = {
      model: 'dummy-image',
      created_at: new Date(),
      done: false,
      done_reason: '',
      context: [],
      total_duration: 0,
      load_duration: 0,
      prompt_eval_count: 0,
      prompt_eval_duration: 0,
      eval_count: 0,
      eval_duration: 0,
      completed: 5,
      total: 20,
    }

    const client = new Ollama()
    vi.spyOn(client as any, 'processStreamableRequest').mockResolvedValue(mockResponse)

    const response = await client.generate({
      model: 'dummy-image',
      prompt: 'a sunset',
    })

    expect(response.completed).toBe(5)
    expect(response.total).toBe(20)
    expect(response.done).toBe(false)
  })
})

describe('streaming tool arguments', () => {
  async function readToolArgument(bytes: number[]) {
    const encoder = new TextEncoder()
    const body = new Uint8Array([
      ...encoder.encode('{"message":{"role":"assistant","tool_calls":[{"function":{"name":"find","arguments":{"q":"'),
      ...bytes,
      ...encoder.encode('"}}}]},"done":true}\n'),
    ])
    const client = new Ollama({ fetch: async () => new Response(body) })
    const stream = await client.chat({ model: 'dummy', messages: [], stream: true })
    for await (const part of stream) {
      return part.message.tool_calls?.[0].function.arguments.q
    }
  }

  it('rejects invalid UTF-8 instead of yielding a mutated tool argument', async () => {
    await expect(readToolArgument([0xc3])).rejects.toThrow(TypeError)
  })

  it.each([0xff, 0xc3])('untracks a stream after invalid UTF-8 byte %i', async (byte) => {
    const client = new Ollama({ fetch: async () => new Response(Uint8Array.of(byte)) })
    const stream = await client.chat({ model: 'dummy', messages: [], stream: true })
    const abort = vi.spyOn(stream, 'abort')
    await expect(stream[Symbol.asyncIterator]().next()).rejects.toThrow(TypeError)
    client.abort()
    expect(abort).not.toHaveBeenCalled()
  })

  it('keeps an open response with a provider error abortable', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"error":"bad"}\n'))
      },
    })
    let signal: AbortSignal | null | undefined
    const client = new Ollama({
      fetch: async (_, init) => {
        signal = init?.signal
        return new Response(body)
      },
    })
    const stream = await client.chat({ model: 'dummy', messages: [], stream: true })
    await expect(stream[Symbol.asyncIterator]().next()).rejects.toThrow('bad')
    client.abort()
    expect(signal?.aborted).toBe(true)
  })

  it('preserves a replacement character actually emitted by the model', async () => {
    await expect(readToolArgument([0xef, 0xbf, 0xbd])).resolves.toBe('\uFFFD')
  })
})
