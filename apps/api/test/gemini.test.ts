import { describe, expect, it } from 'vitest'
import { GeminiProvider, thinkingLevelFromEnv } from '../src/llm/gemini.js'
import { createProviderFromEnv } from '../src/llm/index.js'
import { estimateKrw } from '../src/llm/pricing.js'
import { LlmError } from '../src/llm/types.js'

/** 가짜 fetch. 실제 Gemini를 부르지 않는다. 키는 테스트용 문자열이다. */
const KEY = 'test-key-not-real'

interface Call {
  url: string
  headers: Record<string, string>
  body: {
    generationConfig: Record<string, unknown> & { thinkingConfig?: { thinkingLevel: string } }
    contents: unknown[]
    systemInstruction?: unknown
  }
}

function fakeFetch(replies: Array<{ status?: number; body: unknown } | 'hang'>) {
  const calls: Call[] = []
  const impl: typeof fetch = (input, init) => {
    calls.push({
      url: String(input),
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(String(init?.body)),
    })
    const reply = replies.shift()
    if (!reply) throw new Error('no scripted reply')
    if (reply === 'hang') {
      return new Promise<Response>((_, reject) => {
        const signal = init?.signal as AbortSignal
        signal.addEventListener('abort', () => reject(signal.reason))
      })
    }
    const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body)
    return Promise.resolve(new Response(text, { status: reply.status ?? 200 }))
  }
  return { impl, calls }
}

const ok = (text: string, usage: Record<string, number> = {}, finishReason = 'STOP') => ({
  body: {
    candidates: [{ finishReason, content: { parts: [{ text: '생각', thought: true }, { text }] } }],
    usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 900, thoughtsTokenCount: 0, ...usage },
  },
})

const request = { messages: [{ role: 'system' as const, content: 's' }, { role: 'user' as const, content: 'u' }] }

describe('GeminiProvider', () => {
  it('sends thinkingLevel low by default, the key in a header, and JSON mode', async () => {
    const { impl, calls } = fakeFetch([ok('{"a":1}')])
    const provider = new GeminiProvider({ apiKey: KEY, fetchImpl: impl })
    const response = await provider.complete({ ...request, responseSchema: { type: 'OBJECT' }, maxOutputTokens: 2048 })
    expect(response.text).toBe('{"a":1}')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent')
    expect(calls[0].url).not.toContain(KEY)
    expect(calls[0].headers['x-goog-api-key']).toBe(KEY)
    expect(calls[0].body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT' },
      maxOutputTokens: 2048,
      thinkingConfig: { thinkingLevel: 'low' },
    })
  })

  it('omits thinkingConfig when the level is off or empty', async () => {
    expect(thinkingLevelFromEnv(undefined)).toBe('low')
    expect(thinkingLevelFromEnv('')).toBeNull()
    expect(thinkingLevelFromEnv(' OFF ')).toBeNull()
    expect(thinkingLevelFromEnv('high')).toBe('high')
    const { impl, calls } = fakeFetch([ok('{}')])
    await new GeminiProvider({ apiKey: KEY, fetchImpl: impl, thinkingLevel: thinkingLevelFromEnv('off') }).complete(request)
    expect(calls[0].body.generationConfig.thinkingConfig).toBeUndefined()
    expect(calls[0].body.generationConfig.maxOutputTokens).toBeUndefined()
  })

  it('drops thinkingConfig and resends once when the model answers 400 not supported', async () => {
    const unsupported = {
      status: 400,
      body: { error: { code: 400, message: 'Thinking level minimal is not supported for this model.', status: 'INVALID_ARGUMENT' } },
    }
    const { impl, calls } = fakeFetch([unsupported, ok('{"a":1}'), ok('{"a":2}')])
    const provider = new GeminiProvider({ apiKey: KEY, fetchImpl: impl, thinkingLevel: 'minimal' })
    expect((await provider.complete(request)).text).toBe('{"a":1}')
    expect(calls).toHaveLength(2)
    expect(calls[0].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' })
    expect(calls[1].body.generationConfig.thinkingConfig).toBeUndefined()
    // 다음 호출부터는 처음부터 뺀다.
    await provider.complete(request)
    expect(calls).toHaveLength(3)
    expect(calls[2].body.generationConfig.thinkingConfig).toBeUndefined()
  })

  it('resends without thinkingConfig for every call that sent it, even when two calls fail at once', async () => {
    const unsupported = {
      status: 400,
      body: { error: { code: 400, message: 'Thinking level minimal is not supported for this model.', status: 'INVALID_ARGUMENT' } },
    }
    const { impl, calls } = fakeFetch([unsupported, unsupported, ok('{"a":1}'), ok('{"a":2}')])
    const provider = new GeminiProvider({ apiKey: KEY, fetchImpl: impl, thinkingLevel: 'minimal' })
    // 첫 호출이 필드를 비운 뒤에 둘째 호출의 400이 도착해도, 둘째 호출은 자기가 보낸 값을 보고 다시 보낸다.
    const [first, second] = await Promise.all([provider.complete(request), provider.complete(request)])
    expect([first.text, second.text].sort()).toEqual(['{"a":1}', '{"a":2}'])
    expect(calls).toHaveLength(4)
    expect(calls[2].body.generationConfig.thinkingConfig).toBeUndefined()
    expect(calls[3].body.generationConfig.thinkingConfig).toBeUndefined()
  })

  it('does not resend on a 400 that is not about thinking', async () => {
    const { impl, calls } = fakeFetch([{ status: 400, body: { error: { message: 'Invalid JSON payload' } } }])
    const provider = new GeminiProvider({ apiKey: KEY, fetchImpl: impl })
    await expect(provider.complete(request)).rejects.toMatchObject({ kind: 'http', status: 400 })
    expect(calls).toHaveLength(1)
  })

  it('keeps the provider error body out of the message', async () => {
    const { impl } = fakeFetch([{ status: 503, body: { error: { message: 'The model is overloaded. project=secret-project-123' } } }])
    const error = await new GeminiProvider({ apiKey: KEY, fetchImpl: impl }).complete(request).catch((caught) => caught)
    expect(error).toBeInstanceOf(LlmError)
    expect(error.kind).toBe('http')
    expect(error.status).toBe(503)
    expect(error.message).toBe('Gemini 오류 (503)')
    expect(error.detail).toContain('overloaded')
    expect(`${error.message} ${error.detail}`).not.toContain(KEY)
  })

  it('aborts at timeoutMs and reports a timeout', async () => {
    const { impl, calls } = fakeFetch(['hang'])
    const started = Date.now()
    const error = await new GeminiProvider({ apiKey: KEY, fetchImpl: impl }).complete({ ...request, timeoutMs: 30 }).catch((caught) => caught)
    expect(error).toBeInstanceOf(LlmError)
    expect(error.kind).toBe('timeout')
    expect(Date.now() - started).toBeLessThan(1000)
    expect(calls).toHaveLength(1)
  })

  it('reports thoughts apart from output tokens, flags truncation, and rejects an empty answer', async () => {
    const { impl } = fakeFetch([
      ok('{"a":1}', { candidatesTokenCount: 157, thoughtsTokenCount: 833 }),
      ok('{"a":', {}, 'MAX_TOKENS'),
      { body: { candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] } },
    ])
    const provider = new GeminiProvider({ apiKey: KEY, fetchImpl: impl })
    const first = await provider.complete(request)
    expect(first.usage).toEqual({ inputTokens: 1200, outputTokens: 157, thoughtsTokens: 833 })
    expect(first.truncated).toBe(false)
    // 생각 토큰은 출력 단가: (157 + 833) × 3.75 + 1200 × 0.75 = 4612.5 USD/1M → × 1400 = 6.46원.
    expect(estimateKrw(first.usage, { inputUsdPerMtok: 0.75, outputUsdPerMtok: 3.75, usdKrw: 1400 })).toBe(6.46)
    expect((await provider.complete(request)).truncated).toBe(true)
    await expect(provider.complete(request)).rejects.toMatchObject({ kind: 'empty', detail: 'finishReason=SAFETY' })
  })

  it('reads GEMINI_THINKING_LEVEL from the environment', async () => {
    expect(createProviderFromEnv({ LLM_PROVIDER: 'mock', GEMINI_API_KEY: KEY }).id).toBe('mock')
    expect(createProviderFromEnv({ GEMINI_API_KEY: KEY, GEMINI_THINKING_LEVEL: 'off' }).id).toBe('gemini')
  })
})
