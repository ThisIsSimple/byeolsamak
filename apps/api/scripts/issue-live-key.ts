/**
 * 프로덕션 서비스별 API 키(bsk_live_<clientId>_<sig>)를 만든다. DB에 적지 않는다. 같은 시크릿과 clientId는 늘 같은 키다.
 *
 *   cd apps/api
 *   API_KEY_SIGNING_SECRET=... npx tsx scripts/issue-live-key.ts <clientId>
 *
 * 시크릿은 프로덕션 Worker(byeolsamak-api)의 값이다. 스테이징 값이 아니다. 환경 변수로만 받고 출력하지 않는다.
 * 표준 출력에는 키 한 줄만 나온다. 키는 그 서비스 담당자에게만 건넨다. 키 하나만 끊는 기능은 없다(시크릿을 바꾸면 전부 무효).
 */
import { signLiveApiKey } from '../src/auth/live.js'

async function main(): Promise<number> {
  const clientId = process.argv[2]
  const secret = process.env.API_KEY_SIGNING_SECRET
  if (!clientId || process.argv.length > 3) {
    console.error('사용법: API_KEY_SIGNING_SECRET=... npx tsx scripts/issue-live-key.ts <clientId>')
    console.error('clientId는 [a-z0-9-] 3~32자입니다. 예: partner-app')
    return 2
  }
  if (!secret?.trim()) {
    console.error('API_KEY_SIGNING_SECRET 환경 변수가 비어 있습니다. 프로덕션 Worker의 시크릿과 같은 값을 넣으세요.')
    return 2
  }
  try {
    console.log(await signLiveApiKey(secret, clientId))
    return 0
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 2
  }
}

process.exitCode = await main()
