import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse } from './types.js'

const DEFAULT_MODEL = 'gemini-3.8-flash'

/** gemini-3.8-flash는 기본이 생각 켬이다. low면 생각 토큰이 0에 가깝고 응답이 빨라진다. minimal은 이 모델에서 400이다. */
export const DEFAULT_THINKING_LEVEL = 'low'

/** GEMINI_THINKING_LEVEL. 없으면 low, 빈 값이나 off면 필드를 보내지 않는다(모델 기본값). */
export function thinkingLevelFromEnv(value: string | undefined): string | null {
  if (value === undefined) return DEFAULT_THINKING_LEVEL
  const level = value.trim().toLowerCase()
  if (level === '' || level === 'off' || level === 'none') return null
  return level
}

export class GeminiProvider implements LlmProvider {
  readonly id = 'gemini' as const
  readonly model: string
  private readonly apiKey: string
  private readonly fetchImpl: typeof fetch
  private thinkingLevel: string | null

  constructor(options: { apiKey: string; model?: string; fetchImpl?: typeof fetch; thinkingLevel?: string | null }) {
    if (!options.apiKey) throw new Error('GEMINI_API_KEY가 비어 있습니다.')
    this.apiKey = options.apiKey
    this.model = options.model || DEFAULT_MODEL
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
    this.thinkingLevel = options.thinkingLevel === undefined ? DEFAULT_THINKING_LEVEL : options.thinkingLevel
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    // 한 번의 complete() 안에서는 생각 필드를 빼고 다시 보내더라도 같은 시한을 쓴다.
    const signal = request.timeoutMs ? AbortSignal.timeout(Math.max(1, Math.floor(request.timeoutMs))) : undefined
    // 이 호출이 실제로 보낸 값으로 판단한다. 동시에 나간 다른 호출이 먼저 this.thinkingLevel을 비워도 이 호출은 필드를 빼고 다시 보낸다.
    const sent = this.thinkingLevel
    let response = await this.send(request, sent, signal)
    if (response.status === 400 && sent && /thinking/i.test(response.body)) {
      // 이 모델이 thinkingLevel 값을 받지 않는다. 필드를 빼고 한 번만 다시 보내고, 이후 호출에서도 뺀다.
      if (this.thinkingLevel) console.warn(`gemini: thinkingLevel=${sent} 을 ${this.model} 이 받지 않아 필드를 뺍니다.`)
      this.thinkingLevel = null
      response = await this.send(request, null, signal)
    }
    if (response.status < 200 || response.status >= 300) {
      throw new LlmError('http', `Gemini 오류 (${response.status})`, response.status, response.body.slice(0, 400))
    }
    let parsed: GeminiResponse
    try {
      parsed = JSON.parse(response.body) as GeminiResponse
    } catch {
      throw new LlmError('empty', 'Gemini 응답을 읽지 못했습니다.', response.status, response.body.slice(0, 400))
    }
    const candidate = parsed.candidates?.[0]
    const text = (candidate?.content?.parts ?? [])
      .filter((part) => part.thought !== true)
      .map((part) => part.text ?? '')
      .join('')
      .trim()
    const usage = parsed.usageMetadata
    if (!text) {
      const why = candidate?.finishReason ?? parsed.promptFeedback?.blockReason ?? 'no candidates'
      throw new LlmError('empty', 'Gemini가 빈 응답을 돌려줬습니다.', response.status, `finishReason=${why}`)
    }
    return {
      text,
      estimatedTokens: false,
      truncated: candidate?.finishReason === 'MAX_TOKENS',
      usage: {
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: usage?.candidatesTokenCount ?? 0,
        thoughtsTokens: usage?.thoughtsTokenCount ?? 0,
      },
    }
  }

  private async send(
    request: LlmRequest,
    thinkingLevel: string | null,
    signal: AbortSignal | undefined,
  ): Promise<{ status: number; body: string }> {
    const system = request.messages.find((message) => message.role === 'system')?.content ?? ''
    const contents = request.messages
      .filter((message) => message.role === 'user')
      .map((message) => ({ role: 'user', parts: [{ text: message.content }] }))
    try {
      const response = await this.fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify({
            systemInstruction: system ? { parts: [{ text: system }] } : undefined,
            contents,
            generationConfig: {
              temperature: request.temperature ?? 0.7,
              responseMimeType: 'application/json',
              ...(request.responseSchema ? { responseSchema: request.responseSchema } : {}),
              ...(request.maxOutputTokens ? { maxOutputTokens: request.maxOutputTokens } : {}),
              ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
            },
          }),
          signal,
        },
      )
      return { status: response.status, body: await response.text() }
    } catch (error) {
      const name = error instanceof Error ? error.name : ''
      if (name === 'TimeoutError' || name === 'AbortError' || signal?.aborted) {
        throw new LlmError('timeout', `Gemini가 ${request.timeoutMs} ms 안에 답하지 않았습니다.`)
      }
      throw new LlmError('network', 'Gemini에 연결하지 못했습니다.', undefined, name)
    }
  }
}

interface GeminiResponse {
  candidates?: Array<{
    finishReason?: string
    content?: { parts?: Array<{ text?: string; thought?: boolean }> }
  }>
  promptFeedback?: { blockReason?: string }
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    thoughtsTokenCount?: number
  }
}

export { DEFAULT_MODEL }
