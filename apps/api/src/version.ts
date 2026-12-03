/**
 * 캐시 키에 들어가는 버전.
 * CALC_VERSION, ENGINE, FORTUNE_YEAR는 계산 패키지(packages/saju-engine/src/version.ts)가 정한다.
 */
export { CALC_VERSION, ENGINE, FORTUNE_YEAR } from '@byeolsamak/saju-engine'

/** Bump when prompt text changes so cached readings are not reused. */
export const PROMPT_VERSION = '5'
