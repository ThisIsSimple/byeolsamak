/** 공개 API 경로의 머리. 프로덕션은 https://api.byeolsamak.com/v1/... */
export const API_PREFIX = '/v1'
/** 한 Worker 시절의 경로. 웹이 새 주소로 옮긴 뒤 지운다. */
export const LEGACY_API_PREFIX = '/api/v1'

export * from './request.js'
export * from './response.js'
export * from './manse.js'
export * from './today-score.js'
export * from './today-fortune.js'
