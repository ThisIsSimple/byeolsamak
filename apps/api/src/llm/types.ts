export interface LlmMessage {
  role: 'system' | 'user'
  content: string
}

export interface LlmRequest {
  messages: LlmMessage[]
  temperature?: number
  /** Gemini responseSchema. Mock ignores it. */
  responseSchema?: Record<string, unknown>
  /** 이 호출에 쓸 수 있는 시간. 넘으면 LlmError('timeout'). */
  timeoutMs?: number
  /** 출력 토큰 상한. 생각 토큰도 이 안에서 쓴다. */
  maxOutputTokens?: number
  /** 프롬프트를 만든 구조화 입력. mock이 프롬프트 문자열을 파싱하지 않고 이것을 읽는다. Gemini에는 보내지 않는다. */
  context?: unknown
}

export interface TokenUsage {
  inputTokens: number
  /** 응답 본문 토큰. 생각 토큰은 넣지 않는다. */
  outputTokens: number
  /** 생각(thinking) 토큰. 출력 단가로 과금된다. */
  thoughtsTokens: number
}

export interface LlmResponse {
  text: string
  usage: TokenUsage
  /** True when the provider estimated tokens instead of reading them from an API. */
  estimatedTokens: boolean
  /** 출력 상한에 걸려 잘렸다. */
  truncated?: boolean
}

export interface LlmProvider {
  readonly id: 'mock' | 'gemini'
  readonly model: string
  complete(request: LlmRequest): Promise<LlmResponse>
}

/**
 * 제공자 호출 실패. message는 응답에 실어도 되는 말만 담는다.
 * 제공자가 돌려준 오류 본문은 detail에만 두고 로그로만 내보낸다.
 */
export class LlmError extends Error {
  constructor(
    readonly kind: 'timeout' | 'http' | 'network' | 'empty',
    message: string,
    readonly status?: number,
    readonly detail?: string,
  ) {
    super(message)
    this.name = 'LlmError'
  }
}
