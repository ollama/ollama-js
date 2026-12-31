import { describe, expect, it, vi } from 'vitest'
import { Ollama as BrowserOllama } from '../src/browser'
import { Ollama, type Tool } from '../src/index'

const tool: Tool = {
  type: 'function',
  function: {
    name: 'find_routes',
    parameters: {
      type: 'object',
      $defs: {
        stop: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
      properties: {
        trip: {
          type: 'object',
          properties: {
            stops: { type: 'array', items: { $ref: '#/$defs/stop' } },
            departure: {
              anyOf: [{ type: 'integer' }, { type: 'string', format: 'date-time' }],
            },
          },
          required: ['stops'],
          additionalProperties: false,
        },
      },
      required: ['trip'],
    },
  },
}

describe.each([['Node', Ollama], ['browser', BrowserOllama]] as const)(
  '%s tool parameters',
  (_, Client) => {
    it('preserves nested schemas in the chat request', async () => {
      const fetch = vi.fn().mockResolvedValue(new Response('{}'))
      const client = new Client({ fetch })
      await client.chat({ model: 'test', messages: [], tools: [tool] })
      expect(JSON.parse(fetch.mock.calls[0][1].body).tools).toEqual([tool])
    })
  },
)
