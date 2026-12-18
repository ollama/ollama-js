import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Ollama } from '../src/browser'
import { get, parseJSON } from '../src/utils'

describe('get Function Header Tests', () => {
  const mockFetch = vi.fn();
  const mockResponse = new Response(null, { status: 200 });

  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(mockResponse);
  });

  const defaultHeaders = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'User-Agent': expect.stringMatching(/ollama-js\/.*/)
  };

  it('should use default headers when no headers provided', async () => {
    await get(mockFetch, 'http://example.com');
    
    expect(mockFetch).toHaveBeenCalledWith('http://example.com', {
      headers: expect.objectContaining(defaultHeaders)
    });
  });

  it('should handle Headers instance', async () => {
    const customHeaders = new Headers({
      'Authorization': 'Bearer token',
      'X-Custom': 'value'
    });

    await get(mockFetch, 'http://example.com', { headers: customHeaders });

    expect(mockFetch).toHaveBeenCalledWith('http://example.com', {
      headers: expect.objectContaining({
        ...defaultHeaders,
        'authorization': 'Bearer token',
        'x-custom': 'value'
      })
    });
  });

  it('should handle plain object headers', async () => {
    const customHeaders = {
      'Authorization': 'Bearer token',
      'X-Custom': 'value'
    };

    await get(mockFetch, 'http://example.com', { headers: customHeaders });

    expect(mockFetch).toHaveBeenCalledWith('http://example.com', {
      headers: expect.objectContaining({
        ...defaultHeaders,
        'Authorization': 'Bearer token',
        'X-Custom': 'value'
      })
    });
  });

  it('should not allow custom headers to override default User-Agent', async () => {
    const customHeaders = {
      'User-Agent': 'custom-agent'
    };

    await get(mockFetch, 'http://example.com', { headers: customHeaders });

    expect(mockFetch).toHaveBeenCalledWith('http://example.com', {
      headers: expect.objectContaining({
        'User-Agent': expect.stringMatching(/ollama-js\/.*/)
      })
    });
  });

  it('should handle empty headers object', async () => {
    await get(mockFetch, 'http://example.com', { headers: {} });

    expect(mockFetch).toHaveBeenCalledWith('http://example.com', {
      headers: expect.objectContaining(defaultHeaders)
    });
  });
});

describe('parseJSON UTF-8 multibyte character handling', () => {
  it('should correctly decode multibyte UTF-8 characters split across chunk boundaries', async () => {
    const encoder = new TextEncoder()

    // Create chunks where the 'ь' character (UTF-8: 0xD1 0x8C) is split
    const chunks = [
      new Uint8Array([...encoder.encode('{"text":"использоват'), 0xd1]),
      new Uint8Array([0x8c, ...encoder.encode('"}\n')]),
    ]

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk)
        }
        controller.close()
      },
    })

    const itr = parseJSON<{ text: string }>(stream)
    const { value } = await itr.next()
    expect(value?.text).toBe('использовать')
  })
});


describe('OLLAMA_API_KEY header isolation', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.stubEnv('OLLAMA_API_KEY', 'secret-key')
    mockFetch.mockReset()
    mockFetch.mockImplementation(async () => new Response('{}', { status: 200 }))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  const sentHeaders = (call: number) => mockFetch.mock.calls[call][1].headers

  it('adds the API key for ollama.com without mutating the caller headers', async () => {
    const callerHeaders = { 'X-Custom': 'value' }

    await get(mockFetch, 'https://ollama.com/api/tags', { headers: callerHeaders })

    expect(sentHeaders(0)['Authorization']).toBe('Bearer secret-key')
    expect(callerHeaders).toEqual({ 'X-Custom': 'value' })
  })

  it('does not leak the API key when the caller reuses headers on another host', async () => {
    const callerHeaders = { 'X-Custom': 'value' }

    await get(mockFetch, 'https://ollama.com/api/tags', { headers: callerHeaders })
    await get(mockFetch, 'http://other.internal:11434/api/tags', { headers: callerHeaders })

    expect(sentHeaders(0)['Authorization']).toBe('Bearer secret-key')
    expect(sentHeaders(1)['Authorization']).toBeUndefined()
  })

  it('does not leak the API key from webSearch to later local requests', async () => {
    const callerHeaders = { 'X-Custom': 'value' }
    const client = new Ollama({
      host: 'http://other.internal:11434',
      headers: callerHeaders,
      fetch: mockFetch,
    })

    await client.webSearch({ query: 'ollama' })
    await client.list()

    expect(mockFetch.mock.calls[0][0]).toBe('https://ollama.com/api/web_search')
    expect(sentHeaders(0)['Authorization']).toBe('Bearer secret-key')
    expect(mockFetch.mock.calls[1][0]).toBe('http://other.internal:11434/api/tags')
    expect(sentHeaders(1)['Authorization']).toBeUndefined()
    expect(callerHeaders).toEqual({ 'X-Custom': 'value' })
  })

  it('respects a caller-supplied Authorization header, case-insensitively', async () => {
    await get(mockFetch, 'https://ollama.com/api/tags', {
      headers: { Authorization: 'Bearer mine' },
    })
    await get(mockFetch, 'https://ollama.com/api/tags', {
      headers: { authorization: 'Bearer lower' },
    })

    expect(sentHeaders(0)['Authorization']).toBe('Bearer mine')
    expect(sentHeaders(1)['Authorization']).toBeUndefined()
    expect(sentHeaders(1)['authorization']).toBe('Bearer lower')
  })
})
