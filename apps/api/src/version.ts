/**
 * 캐시 키에 들어가는 버전.
 * CALC_VERSION, ENGINE, FORTUNE_YEAR는 계산 패키지(packages/saju-engine/src/version.ts)가 정한다.
 */
export { CALC_VERSION, ENGINE, FORTUNE_YEAR } from '@byeolsamak/saju-engine'

/** Bump when prompt text changes so cached readings are not reused. */
export const PROMPT_VERSION = '10'

/**
 * 일일 풀이(POST /v1/readings/daily)의 프롬프트·검사 버전. 일일 풀이의 캐시 키에만 들어간다.
 * 일일 풀이의 프롬프트를 고치면 이 값만 올린다. PROMPT_VERSION을 올리지 않아도 되고, 주제 풀이의 캐시 키는 그대로다.
 */
export const DAILY_PROMPT_VERSION = 'daily-1'

/**
 * 궁합(POST /v1/readings/compatibility)의 프롬프트·검사 버전. 궁합 캐시 키에만 들어간다.
 * 궁합의 지시문, [두 사람 사이] 줄, 근거 줄 검사(checkPairClaims)를 고치면 이 값만 올린다. 다섯 주제의 캐시 키는 그대로다.
 * 두 사람 사이를 계산하는 규칙(엔진의 pair.ts)을 고치면 CALC_VERSION을 올린다.
 */
export const COMPATIBILITY_PROMPT_VERSION = 'compatibility-2'

export const TODAY_FORTUNE_PROMPT_VERSION = 'today-fortune-3'

/**
 * 오늘의 운세 점수(POST /v1/readings/today-score)의 프롬프트·검사 버전. 오늘의 운세 점수 캐시 키에만 들어간다.
 * 점수 함수(엔진)를 바꾸면 CALC_VERSION이, 문장 틀·프롬프트·행운 표를 바꾸면 이 값이 오른다.
 */
export const TODAY_SCORE_PROMPT_VERSION = 'today-score-1'
