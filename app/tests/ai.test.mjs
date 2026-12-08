import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiClient, AiTimeoutError, ContextLengthError, isContextLengthFailure } from '../electron/ai.mjs';

afterEach(() => vi.unstubAllGlobals());

describe('AiClient', () => {
  it('normalizes compatible chat completion endpoints', () => {
    const client = new AiClient(() => ({}));
    expect(client.endpoint('https://api.example/v1/')).toBe('https://api.example/v1/chat/completions');
    expect(client.endpoint('https://api.example/v1/chat/completions')).toBe('https://api.example/v1/chat/completions');
  });

  it('does not make a request without an API key', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const client = new AiClient(() => ({ apiKey: '' }));
    await expect(client.completeJson([])).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves a structured memory-maintenance envelope from fenced JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '```json\n{"memories":[{"content":"记忆"}]}\n```' } }] }),
    }));
    const client = new AiClient(() => ({ apiKey: 'key', baseUrl: 'https://api.example/v1', model: 'm' }));
    await expect(client.completeJson([])).resolves.toEqual({ memories: [{ content: '记忆' }] });
  });

  it('retries JSON completion without response_format for compatible providers', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 400 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content: '{"memories":[]}' } }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const client = new AiClient(() => ({ apiKey: 'key', baseUrl: 'https://api.example/v1', model: 'm' }));
    await expect(client.completeJson([])).resolves.toEqual({ memories: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).not.toHaveProperty('response_format');
  });

  it('aborts a timed-out JSON completion instead of leaving it running', async () => {
    const fetchMock = vi.fn((url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new AiClient(() => ({ apiKey: 'key', baseUrl: 'https://api.example/v1', model: 'm' }));
    await expect(client.completeJson([], { timeoutMs: 50 })).rejects.toBeInstanceOf(AiTimeoutError);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('uses one total timeout budget across the response_format compatibility retry', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 400 })
      .mockImplementationOnce((url, options) => new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new AiClient(() => ({ apiKey: 'key', baseUrl: 'https://api.example/v1', model: 'm' }));
    const startedAt = Date.now();
    await expect(client.completeJson([], { timeoutMs: 60 })).rejects.toBeInstanceOf(AiTimeoutError);
    expect(Date.now() - startedAt).toBeLessThan(180);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects a stream that ends without displayable content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      body: new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"reasoning_content":"thinking"}}]}\n\ndata: [DONE]')); controller.close(); } })
    }));
    const client = new AiClient(() => ({ apiKey: 'key', baseUrl: 'https://api.example/v1', model: 'm' }));
    await expect(client.stream({ requestId: 'r', messages: [], onDelta: vi.fn() })).rejects.toThrow('没有返回可显示的正文');
  });

  it('classifies provider context-window errors for a silent compressed retry', async () => {
    expect(isContextLengthFailure(400, 'maximum context length is 8192 tokens')).toBe(true);
    expect(isContextLengthFailure(500, 'maximum context length is 8192 tokens')).toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => '{"error":{"code":"context_length_exceeded","message":"maximum context length is 8192 tokens"}}',
    }));
    const client = new AiClient(() => ({ apiKey: 'key', baseUrl: 'https://api.example/v1', model: 'm' }));
    await expect(client.stream({ requestId: 'context-limit', messages: [], onDelta: vi.fn() })).rejects.toBeInstanceOf(ContextLengthError);
  });
});
