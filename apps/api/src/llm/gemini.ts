import type { LlmProvider, LlmRequest, LlmResponse } from './types.js'

const DEFAULT_MODEL = 'gemini-3.8-flash'

export class GeminiProvider implements LlmProvider {
  readonly id = 'gemini' as const
  readonly model: string
  private readonly apiKey: string
  private readonly fetchImpl: typeof fetch

  constructor(options: { apiKey: string; model?: string; fetchImpl?: typeof fetch }) {
    if (!options.apiKey) throw new Error('GEMINI_API_KEY가 비어 있습니다.')
    this.apiKey = options.apiKey
    this.model = options.model || DEFAULT_MODEL
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const system = request.messages.find((message) => message.role === 'system')?.content ?? ''
    const contents = request.messages
      .filter((message) => message.role === 'user')
      .map((message) => ({ role: 'user', parts: [{ text: message.content }] }))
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
          },
        }),
      },
    )
    const body = await response.text()
    if (!response.ok) {
      throw new Error(`Gemini 오류 (${response.status}): ${body.slice(0, 400)}`)
    }
    const parsed = JSON.parse(body) as GeminiResponse
    const parts = parsed.candidates?.[0]?.content?.parts ?? []
    const text = parts
      .filter((part) => part.thought !== true)
      .map((part) => part.text ?? '')
      .join('')
      .trim()
    if (!text) throw new Error('Gemini가 빈 응답을 돌려줬습니다.')
    const usage = parsed.usageMetadata
    return {
      text,
      estimatedTokens: false,
      usage: {
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
      },
    }
  }
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    thoughtsTokenCount?: number
  }
}

export { DEFAULT_MODEL }
