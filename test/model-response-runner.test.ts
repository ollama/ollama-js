import { describe, expect, expectTypeOf, it } from 'vitest'
import { Ollama } from '../src/browser'
import type { ModelResponse } from '../src/interfaces'

const baseModel = {
  name: 'example:latest',
  modified_at: new Date('2026-01-01T00:00:00Z'),
  model: 'example:latest',
  size: 1024,
  digest: 'sha256:0000',
  details: {
    parent_model: '',
    format: 'gguf',
    family: 'test',
    families: ['test'],
    parameter_size: '1B',
    quantization_level: 'F16',
  },
  expires_at: new Date('2026-01-01T00:05:00Z'),
  size_vram: 1024,
} satisfies ModelResponse

describe('ModelResponse.runner', () => {
  it('accepts string values, preserves omission, and rejects numeric values', async () => {
    const withRunner: ModelResponse = { ...baseModel, runner: 'llama' }
    const withoutRunner: ModelResponse = { ...baseModel }

    // @ts-expect-error runner must be a string when present
    const numericRunner: ModelResponse = { ...baseModel, runner: 42 }

    expectTypeOf<ModelResponse['runner']>().toEqualTypeOf<string | undefined>()
    expect(withRunner.runner).toBe('llama')
    expect(withoutRunner.runner).toBeUndefined()
    expect(numericRunner.runner).toBe(42)

    const client = new Ollama({
      host: 'http://ollama.test',
      fetch: async (url) => {
        expect(new URL(String(url)).pathname).toBe('/api/ps')
        return new Response(JSON.stringify({ models: [withRunner, withoutRunner] }), {
          headers: { 'content-type': 'application/json' },
        })
      },
    })

    const res = await client.ps()
    expect(res.models[0].runner).toBe('llama')
    expect(res.models[1].runner).toBeUndefined()
  })
})
