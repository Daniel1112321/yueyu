export class ContextLengthError extends Error {
  constructor(message = '模型上下文长度超限') {
    super(message);
    this.name = 'ContextLengthError';
  }
}

export class AiTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`Fast model request timed out after ${timeoutMs}ms`);
    this.name = 'AiTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export function isContextLengthFailure(status, detail = '') {
  return [400, 413, 422].includes(Number(status)) && /context.{0,24}(length|window)|maximum context|max(?:imum)?[_\s-]*tokens|too many tokens|prompt is too long|上下文.{0,8}(超|长)|令牌.{0,8}超/iu.test(String(detail || ''));
}

export class AiClient {
  constructor(getConfig) { this.getConfig = getConfig; this.controllers = new Map(); }
  endpoint(baseUrl) { const base = baseUrl.replace(/\/$/, ''); return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`; }
  async completeJson(messages, { timeoutMs = 20_000, maxTokens = 900, temperature = 0.1 } = {}) {
    const cfg = this.getConfig();
    if (!cfg.apiKey) return [];
    const budgetMs = Math.max(50, Number(timeoutMs) || 20_000);
    const deadline = Date.now() + budgetMs;
    const request = async (withFormat) => {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) throw new AiTimeoutError(budgetMs);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remainingMs);
      try {
        const response = await fetch(this.endpoint(cfg.baseUrl), {
          method: 'POST',
          signal: controller.signal,
          headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify({ model: cfg.modelFast || cfg.model, messages, temperature, max_tokens: maxTokens, ...(withFormat ? { response_format: { type: 'json_object' } } : {}) })
        });
        const data = response.ok ? await response.json() : null;
        return { response, data };
      } catch (error) {
        if (controller.signal.aborted || error?.name === 'AbortError') throw new AiTimeoutError(budgetMs);
        throw error;
      } finally {
        clearTimeout(timer);
      }
    };
    let result = await request(true);
    // A number of OpenAI-compatible providers do not implement response_format.
    if (!result.response.ok && [400, 404, 422].includes(result.response.status)) result = await request(false);
    if (!result.response.ok) return [];
    const data = result.data;
    const content = data.choices?.[0]?.message?.content;
    const raw = Array.isArray(content) ? content.map((part) => part?.text || '').join('') : (content || '[]');
    const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
    const candidates = [cleaned];
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i); if (fenced) candidates.push(fenced[1].trim());
    const firstObject = cleaned.indexOf('{'), lastObject = cleaned.lastIndexOf('}');
    if (firstObject >= 0 && lastObject > firstObject) candidates.push(cleaned.slice(firstObject, lastObject + 1));
    const firstArray = cleaned.indexOf('['), lastArray = cleaned.lastIndexOf(']');
    if (firstArray >= 0 && lastArray > firstArray) candidates.push(cleaned.slice(firstArray, lastArray + 1));
    for (const candidate of candidates) {
      try { return JSON.parse(candidate); } catch {}
    }
    return [];
  }
  async stream({ requestId, messages, onDelta }) {
    const cfg = this.getConfig();
    if (!cfg.apiKey) throw new Error('请先在设置中填写 API Key');
    const controller = new AbortController(); this.controllers.set(requestId, controller);
    try {
      const response = await fetch(this.endpoint(cfg.baseUrl), {
      method: 'POST', signal: controller.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.model, messages, temperature: cfg.temperature, max_tokens: cfg.maxTokens, stream: true })
    });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        if (isContextLengthFailure(response.status, detail)) throw new ContextLengthError();
        throw new Error(`API 请求失败（${response.status}）`);
      }
      if (!response.body) throw new Error('API 响应没有可读取的内容');
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let sawContent = false;
      const consume = (line) => {
        if (!line.startsWith('data:')) return;
        const text = line.slice(5).trim(); if (!text || text === '[DONE]') return;
        try { const data = JSON.parse(text); const delta = data.choices?.[0]?.delta?.content || ''; if (delta) { sawContent = true; onDelta(delta); } } catch {}
      };
      while (true) {
      const { done, value } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n'); buffer = lines.pop() || '';
      for (const line of lines) consume(line.trimEnd());
      }
      buffer += decoder.decode();
      if (buffer.trim()) consume(buffer.trimEnd());
      if (!sawContent) throw new Error('模型没有返回可显示的正文，请提高最大回复长度或更换模型后重试');
    } finally {
      this.controllers.delete(requestId);
    }
  }
  abort(requestId) { this.controllers.get(requestId)?.abort(); this.controllers.delete(requestId); }
}
