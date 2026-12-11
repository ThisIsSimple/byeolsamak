# 프로덕션 인증 (2026-12-01)

- `https://api.byeolsamak.com/v1`: 스테이징과 같은 흐름. `bsk_live_<clientId>_<sig>` → `POST /v1/auth/token` → 1시간 HS256 토큰 → `Authorization: Bearer`.
- 코드: `apps/api/src/auth/live.ts`(키·토큰), `apps/api/src/api/auth.ts`(라우트·미들웨어), `apps/api/src/index.ts`가 늘 켠다. 테스트 `apps/api/test/live-auth.test.ts`.
- 시크릿: Worker 시크릿 `API_KEY_SIGNING_SECRET`(byeolsamak-api). 스테이징과 다른 값. 비면 503 `auth_unavailable`로 닫힌다.
- 공개 데모 키 없음. `bsk_test_` → 403 `test_key_on_live`. `X-Saju-Simulate` 없음.
- 키 하나만 끊는 기능은 없다. 시크릿을 바꾸면 모든 키와 토큰이 무효다(웹 키 포함 → 웹 시크릿도 다시 넣을 것).
- 발급: `cd apps/api && API_KEY_SIGNING_SECRET=... npx tsx scripts/issue-live-key.ts <clientId>`.
- 발급한 clientId: `tsugumi`(츠구미), `saju-web`(공식 웹 서버 쪽 전용).
- 인증 오류의 본문도 다른 오류와 같다: `{ "error": { "code", "message" }, "requestId" }`. 키와 토큰은 응답과 로그에 되돌려 적지 않는다. 로그에는 `requestId`, 사건, clientId만 남는다.
- `GET /v1/personas`도 토큰이 필요하다. private 페르소나(`sarak`)는 토큰의 clientId가 `tsugumi`일 때만 보이고 쓸 수 있다. [personas.md](personas.md).

## 공식 웹(byeolsamak.com)

- 화면은 같은 출처 `/v1/...`로 부른다(`apps/web/.env.production`의 `VITE_API_BASE_URL`이 비어 있다).
- 웹 Worker `byeolsamak`(`apps/web/worker/index.ts`)가 `run_worker_first: ["/v1/*"]`로 받아 서비스 바인딩 `API`(byeolsamak-api)로 넘긴다.
  Worker 시크릿 `SAJU_API_KEY`(bsk_live_saju-web_…)로 토큰을 받아 isolate 메모리에 두고 붙인다. 키·토큰은 브라우저로 나가지 않는다.
- 넘기는 경로: GET /v1/health, GET /v1/themes, GET /v1/personas, POST /v1/readings/<id>. 풀이 요청 본문의 `persona`는 Worker가 허용 목록(`yeoul`, `bamnuni`)으로 맞춘다(그 밖의 값은 `yeoul`로 덮어쓴다). 토큰 발급 경로는 넘기지 않는다. 다른 Origin은 403. API의 `x-request-id`는 그대로 화면에 넘기고, Worker가 직접 내는 오류에도 `requestId`를 붙인다.
- 남은 위험: 웹 경로는 이용자 화면이라 원래처럼 누구나 부를 수 있다(호출 제한 없음). 필요하면 Workers Rate Limiting 바인딩을 웹 Worker에 붙인다.
- 로컬: `npm run dev`(Vite)가 /v1 을 localhost:3000 Node API로 넘긴다. Node API는 `API_KEY_SIGNING_SECRET`이 없으면 인증 없이 열린다.
