/** Bump when the chart JSON shape or the rules that fill it change. Cache keys include this. */
export const CALC_VERSION = '1'

/** Bump when prompt text changes so cached readings are not reused. */
export const PROMPT_VERSION = '1'

/** Calculation core. The cross-check pipeline that picked this library is a separate tool. */
export const ENGINE = 'manseryeok@2.0.0'

/** Target year for 신년·세운. 입춘 이후의 간지는 丁未. */
export const FORTUNE_YEAR = 2027
