/**
 * 캐시 키에 들어가는 버전.
 * CALC_VERSION, ENGINE, FORTUNE_YEAR는 계산 패키지(packages/saju-engine/src/version.ts)가 정한다.
 */
export { CALC_VERSION, ENGINE, FORTUNE_YEAR } from '@byeolsamak/saju-engine'

/** Bump when prompt text changes so cached readings are not reused. */
export const PROMPT_VERSION = '8'

/**
 * 일일 풀이(POST /v1/readings/daily)의 프롬프트·검사 버전. 일일 풀이의 캐시 키에만 들어간다.
 * 일일 풀이의 프롬프트를 고치면 이 값만 올린다. PROMPT_VERSION을 올리지 않아도 되고, 주제 풀이의 캐시 키는 그대로다.
 */
export const DAILY_PROMPT_VERSION = 'daily-1'

export const TODAY_FORTUNE_PROMPT_VERSION = 'today-fortune-3'
