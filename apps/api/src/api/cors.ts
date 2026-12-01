/** 프로덕션 웹과 로컬 Vite. 다른 서비스가 브라우저에서 부르려면 CORS_ALLOW_ORIGINS에 출처를 더한다. */
export const DEFAULT_CORS_ORIGINS = [
  'https://saju.yeodam.ai',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const

/** `CORS_ALLOW_ORIGINS`: 쉼표로 나눈 출처 목록. 비어 있으면 기본값. `*`는 버린다. */
export function corsOriginsFromEnv(env: { CORS_ALLOW_ORIGINS?: string }): string[] {
  const listed = (env.CORS_ALLOW_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter((origin) => origin !== '' && origin !== '*')
  return listed.length > 0 ? listed : [...DEFAULT_CORS_ORIGINS]
}
