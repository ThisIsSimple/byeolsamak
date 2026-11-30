export interface LlmMessage {
  role: 'system' | 'user'
  content: string
}

export interface LlmRequest {
  messages: LlmMessage[]
  temperature?: number
  /** Gemini responseSchema. Mock ignores it. */
  responseSchema?: Record<string, unknown>
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
}

export interface LlmResponse {
  text: string
  usage: TokenUsage
  /** True when the provider estimated tokens instead of reading them from an API. */
  estimatedTokens: boolean
}

export interface LlmProvider {
  readonly id: 'mock' | 'gemini'
  readonly model: string
  complete(request: LlmRequest): Promise<LlmResponse>
}
