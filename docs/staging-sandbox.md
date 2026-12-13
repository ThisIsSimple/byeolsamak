# 스테이징 샌드박스 API

다른 서비스가 Reading API 연동을 시험해 보는 자리다. 사주는 프로덕션과 같은 `calculateChart()`로 계산하고, 풀이는 모델 없이 정해 둔 문장 틀에서 고른다. 모델 호출, DB, KV, 바깥 네트워크 호출이 없다.

| | 프로덕션 | 스테이징(샌드박스) |
| --- | --- | --- |
| 주소 | https://api.byeolsamak.com | https://api-staging.byeolsamak.com |
| Worker | `byeolsamak-api` (`wrangler.jsonc`, `src/index.ts`) | `byeolsamak-api-staging` (`wrangler.staging.jsonc`, `src/staging.ts`) |
| 사주 계산 | `packages/saju-engine` | 같다 |
| 풀이 | Gemini | 문장 틀 (`apps/api/src/sandbox/`) |
| 인증 | 없음 | API 키 → 액세스 토큰 → `Authorization: Bearer <토큰>` |
| CORS | 허용 목록 | 모든 출처(`*`) |

경로와 입력 검증은 프로덕션과 같다: `GET /v1/health`, `GET /v1/themes`, `POST /v1/readings/:theme`, `POST /v1/readings/compatibility`, 그리고 전환용 `/api/v1` 별칭. 요청 스키마는 `packages/contracts`를 같이 쓴다. 스테이징에만 `POST /v1/auth/token`이 더 있다.

궁합 응답의 `pair`(두 사람 사이)는 모델 없이 계산만 하므로 프로덕션과 같은 값이 온다([compatibility-pair.md](compatibility-pair.md)). 궁합의 시드에는 응답 모양 표시(`pairShape`)가 들어가, `pair`가 없던 때의 ETag로는 304가 나지 않는다.

궁합의 `relationship`(`lover`, `friend`, `family`, `coworker`)은 프로덕션과 같이 받고 검증한다(목록 밖의 값은 400). 문장 틀은 관계를 반영하지 않아 어느 값이든 같은 응답이다. 관계에 따라 풀이가 달라지는 것은 프로덕션에서만 확인할 수 있다.

페르소나(`GET /v1/personas`, 요청 본문의 `persona`, 400 `unknown_persona`)도 프로덕션과 같다. 인증은 `GET /v1/themes`와 같다. 샌드박스에서의 시드, ETag, `[샌드박스 예시]` 표시는 [personas.md](personas.md).

## 인증

두 단계다. API 키를 액세스 토큰으로 바꾸고, 그 토큰으로 부른다. 코드는 `apps/api/src/sandbox/auth.ts`.

| 경로 | 필요한 것 |
| --- | --- |
| `GET /v1/health` | 없음(공개) |
| `POST /v1/auth/token` | API 키 |
| `GET /v1/themes`, `POST /v1/readings/:theme`, `POST /v1/readings/compatibility` | `Authorization: Bearer <액세스 토큰>` |

프리플라이트(OPTIONS)는 인증을 보지 않는다. `/api/v1` 별칭도 같다.

### API 키

- 공개 데모 키: `bsk_test_demo`. 비밀이 아니다. 문서와 예제에 그대로 적어도 된다. clientId는 `demo`.
- 서비스별 키: `bsk_test_<clientId>_<sig>`.
  - `clientId`는 `[a-z0-9-]` 3~32자. 밑줄은 쓰지 않는다(밑줄이 clientId와 서명을 가른다). `demo`는 데모 키의 자리라 발급하지 않는다.
  - `sig`는 `base64url(HMAC-SHA256(API_KEY_SIGNING_SECRET, "bsk_test_" + clientId))`의 앞 32자.
- DB와 발급 목록이 없다. 서버는 받은 키의 clientId로 서명을 다시 계산해서 일정 시간 비교로 맞춰 본다. 같은 시크릿과 clientId는 늘 같은 키다.
- 그래서 키 하나만 끊을 수 없다. 키를 무효로 하려면 `API_KEY_SIGNING_SECRET`을 바꾼다. 그러면 서비스별 키와 이미 나간 토큰이 모두 죽고, 데모 키만 그대로다. 서비스마다 clientId를 바꿔 다시 발급한다.
- `API_KEY_SIGNING_SECRET`은 Worker 시크릿이다. `wrangler.staging.jsonc`의 `vars`, 저장소, 문서에 값을 적지 않는다. 32바이트 이상의 난수를 쓴다(예: `openssl rand -base64 32`).
- 시크릿이 없어도 Worker는 뜬다. 그때는 데모 키만 통하고 서비스별 키는 401 `invalid_api_key`다.

키 발급(시크릿을 가진 사람만 할 수 있다):

```bash
cd apps/api
API_KEY_SIGNING_SECRET=... npx tsx scripts/issue-sandbox-key.ts partner-app
# bsk_test_partner-app_<32자>
```

스크립트는 시크릿을 환경 변수로만 받고, 키 한 줄만 출력한다. 키는 그 서비스 담당자에게만 건넨다.

### 토큰 받기: `POST /v1/auth/token`

키는 본문 `{ "api_key": "..." }` 또는 `Authorization: Bearer <API 키>`로 보낸다. 둘 다 있으면 본문이 먼저다.

```bash
curl -s https://api-staging.byeolsamak.com/v1/auth/token \
  -H 'Content-Type: application/json' -d '{"api_key":"bsk_test_demo"}'
# {"access_token":"eyJ...","token_type":"Bearer","expires_in":3600}
```

```bash
TOKEN=$(curl -s https://api-staging.byeolsamak.com/v1/auth/token \
  -H 'Authorization: Bearer bsk_test_demo' | jq -r .access_token)

curl -s https://api-staging.byeolsamak.com/v1/readings/natal \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"person":{"nickname":"모래","gender":"female","calendar":"solar","date":"1995-03-15","time":"14:30","birthplace":{"name":"서울"}}}'
```

- 토큰은 1시간(`expires_in: 3600`) 동안 쓴다. 갱신 토큰은 없다. 만료되면(401 `token_expired`) 같은 키로 다시 받는다.
- 토큰은 HS256 JWT다. 클레임은 `sub`(clientId), `env: "staging"`, `iat`, `exp`, `iss: "api-staging.byeolsamak.com"`.
- 서명 키는 `HMAC-SHA256(API_KEY_SIGNING_SECRET, "access-token-v1")`이다. API 키를 서명하는 키와 다르다.
- 시크릿이 없는 스테이징에서는 데모 토큰을 코드에 적힌 **공개 고정 키**(`DEMO_TOKEN_SIGNING_KEY`)로 서명한다. 이 키는 비밀이 아니고, `sub`가 `demo`인 토큰에만 통한다. 데모 키가 원래 공개이고 스테이징은 예시 풀이만 돌려주므로 받아들인 선택이다. 시크릿을 넣으면 이 키는 쓰지 않는다.
- 토큰 응답에는 `Cache-Control: no-store`가 붙는다. 키와 토큰은 응답 문장과 로그에 되돌려 적지 않는다.
- 토큰은 통과 여부만 정한다. 어느 토큰으로 불러도 같은 입력이면 풀이 응답이 같은 바이트다.

### 오류

| 경로 | 상황 | 상태 | `error.code` |
| --- | --- | --- | --- |
| `/v1/auth/token` | 키가 없다, 모양이 다르다, 서명이 틀리다, 시크릿이 없는데 서비스별 키다 | 401 | `invalid_api_key` |
| `/v1/auth/token` | `bsk_live_`로 시작하는 키 | 403 | `live_key_on_test` |
| `/v1/auth/token` | 본문이 JSON이 아니다 | 400 | `invalid_json` |
| themes·풀이 | 헤더가 없거나 `Bearer <값>` 꼴이 아니다 | 401 | `missing_token` |
| themes·풀이 | API 키(`bsk_…`)를 Bearer로 보냈다 | 401 | `api_key_not_token` |
| themes·풀이 | 토큰이 만료됐다 | 401 | `token_expired` |
| themes·풀이 | 서명이 틀리다, 모양이 다르다, `env`나 `iss`가 다르다, 다른 시크릿의 토큰이다 | 401 | `invalid_token` |

401에는 `WWW-Authenticate: Bearer`가 붙는다. 서명이 틀린 토큰은 만료 여부와 상관없이 `invalid_token`이다. themes·풀이 경로에서는 인증이 먼저라서, 토큰이 없으면 없는 주제(404)나 틀린 입력(400)보다 401이 먼저 나온다.

오류 본문은 프로덕션과 같은 모양이다: `{ "error": { "code", "message" }, "requestId" }`. `requestId`는 응답 헤더 `x-request-id`와 같다. 오류 문장은 받은 값(날짜, 키, 주제 이름)을 되풀이하지 않는다.

### 프로덕션

프로덕션(`api.byeolsamak.com`)도 같은 두 단계 인증을 쓴다(키는 `bsk_live_`, 시크릿은 따로). [production-auth.md](production-auth.md). 화면(`byeolsamak.com`)은 브라우저에 키를 두지 않고, 화면 Worker가 서버 쪽에서 토큰을 받아 붙인다.

## 응답

모든 응답(오류, 프리플라이트 포함)에 `X-Saju-Environment: sandbox` 헤더가 붙는다.

풀이 응답 본문은 프로덕션 `ReadingResponse`와 같은 모양에 세 필드가 더 있다.

- `requestId`: 프로덕션은 요청마다 새 UUID다. 샌드박스의 풀이 응답은 `sbx-` 뒤에 시드의 앞 32자를 붙인 값이다(같은 요청이면 같은 바이트를 돌려주기 위해서다). 오류 응답의 `requestId`는 요청마다 새로 만든다. 헤더 `x-request-id`와 같다.

- `environment: "sandbox"`, `sandboxTemplateVersion: "sandbox-1"`, `seed`
- `cache: "none"`, `attempts: 1`, `provider: "sandbox-template"`, `model: "none"`, `sample: true`
- `usage`는 전부 0이다(`inputTokens`, `outputTokens`, `thoughtsTokens`, `estimatedKrw`, `latencyMs`). `estimatedTokens`는 false.
- `charts`는 프로덕션과 같은 계산 결과이고 같은 네 칸이다(`pillars`, `elements`, `caveats`, `uncertain`). 받은 닉네임, 성별, 생년월일, 시간, 출생지는 돌려주지 않는다. `reading.factLine`도 프로덕션과 같은 문자열이다.
- **본편의 길이는 프로덕션과 다르다.** 프로덕션의 기본 페르소나 본편은 여섯 주제와 궁합 모두 긴 본편이다(`outline`, `keywords`, 칸마다 `basis`, 서버가 정한 칸 제목. [reading-schema.md](reading-schema.md)의 '긴 본편'). 샌드박스의 문장 틀은 아직 한 번에 받는 짧은 모양(`sections` 2~3개)이고 `outline`을 싣지 않는다. 궁합도 같다: 프로덕션 궁합 본편의 칸 id(`people`, `talk`, `fill`, `friction`, `daily`, `year`)와 `keywords`, `lucky.note`는 샌드박스에 없다. 계약(`readingResponseSchema`)은 두 모양을 다 받는다. 긴 본편의 칸을 그리는 화면은 프로덕션 미리보기의 `outline`으로 맞춰 본다.
- `reading.summary`는 `[샌드박스 예시] `로 시작한다. 진짜 풀이로 착각하지 않게 하는 표시다.

풀이 응답 헤더: `X-Saju-Sandbox-Seed: <seed>`, `ETag: "<seed>"`, `x-request-id`, `Cache-Control: private, max-age=0`. `If-None-Match`가 맞으면 304다.

`GET /v1/health`는 인증 없이 `{ ok, service, environment: "sandbox", provider: "sandbox-template", model: "none", sample: true, sandboxTemplateVersion, auth: { tokenEndpoint: "/v1/auth/token" } }`을 돌려준다. `GET /v1/themes`의 본문은 프로덕션과 같다.

본문은 16KB까지 받는다. 넘으면 413 `payload_too_large`.

## 같은 입력이면 같은 응답

`seed = sha256(stableStringify({ engine, calcVersion, sandboxTemplateVersion, theme, preview, normalizedInput }))`

- `normalizedInput`은 성별, 양·음력, 윤달, 날짜, 시간, 출생지(이름·경도), 계산 옵션이다. **닉네임은 넣지 않는다.** 닉네임만 바꾸면 시드와 문장은 같고 이름만 달라진다.
- 문장은 시드로 칸마다 하나씩 고른다(`src/sandbox/templates.ts`). 점수와 행운 칸은 차트의 오행 숫자에서, 달별 점수는 시드에서 나온다.
- 응답에 시각이나 난수가 없다. 같은 요청은 같은 바이트다. 액세스 토큰은 시드에 들어가지 않는다. 토큰이 달라도(다른 서비스, 다른 발급 시각) 응답은 같다.
- 주의: ETag는 시드라서 닉네임이 들어가지 않는다. 닉네임만 바꾼 요청에 예전 ETag를 `If-None-Match`로 보내면 304가 온다.
- 만든 풀이는 프로덕션이 모델 출력에 하는 검사(zod 스키마, 미성년 표현, 간지·오행 대조, 절입 경계 안내, 말투)를 그대로 통과한다. 통과하지 못하면 500 `internal`이고, 그건 문장 틀의 버그다.
- `manseryeok`을 올리거나(`ENGINE`), 계산 규칙을 바꾸거나(`CALC_VERSION`), 문장 틀을 고치면(`SANDBOX_TEMPLATE_VERSION`, `src/sandbox/seed.ts`) 시드가 바뀐다.

## 일일 풀이: `POST /v1/readings/daily`

프로덕션과 같은 경로, 같은 입력 검증, 같은 엔진 계산(`calculateDailyChart()`, `calculateToday()`)이다. 요청과 응답의 모양, `hourBranch`의 전제, `today.element`의 규칙(일진 천간의 오행)은 [reading-schema.md](reading-schema.md)의 일일 풀이 절에 있다. `GET /v1/themes`에는 나오지 않는다.

- 응답은 `theme: "daily"`, `on`, `today`, `reading: { line, body, factLine }`에 위의 샌드박스 칸(`environment`, `sandboxTemplateVersion`, `seed`, `cache: "none"`, `sample: true`)이 붙는다. 대운, `fortune2027`, `tenGods2027`, `scores`, `lucky`는 없다.
- 문장은 `src/reading/daily-sample.ts`의 틀에서 시드로 고른다. `line`은 60자, `body`는 200자 이내이고, 프로덕션이 모델 출력에 하는 검사(`validateDaily`)를 그대로 통과한다. 자르지 않는다.
- **문장에 `[샌드박스 예시]` 표시가 없다.** 여울이와 사락 모두 그렇다. 예시라는 표시는 `sample: true`와 `environment: "sandbox"`가 맡는다.
- `seed = sha256(stableStringify({ engine, calcVersion, sandboxTemplateVersion, dailyTemplateVersion, theme: "daily", on, preview, normalizedInput, persona? }))`. 닉네임은 넣지 않는다. 기본 페르소나는 넣지 않는다. 같은 요청은 같은 바이트이고, ETag와 304도 주제 풀이와 같다.
- 일일 풀이의 문장 틀만 고칠 때는 `DAILY_SANDBOX_TEMPLATE_VERSION`(`src/sandbox/seed.ts`)만 올린다. `SANDBOX_TEMPLATE_VERSION`을 올리면 주제 풀이의 시드와 골든이 같이 바뀐다.
- `X-Saju-Simulate`는 아래 표대로 이 경로에서도 같다.
- 스테이징의 문장은 날짜와 명식이 같으면 늘 같다. 프로덕션은 모델이 쓰고 캐시 `hit`이 보장되지 않으므로 같은 요청에도 문장이 달라질 수 있다.

## 오늘의 운세 점수와 만세력

`POST /v1/readings/today-score`, `POST /v1/manse`, `GET /v1/glossary`도 프로덕션과 같은 경로·입력·계산이다. 점수, 시간대, 흐름, 행운 항목, 만세력은 프로덕션과 바이트까지 같고, 오늘의 운세 점수 문장만 점수 띠로 고른 문장 틀이다(시드는 일일 풀이와 같은 재료에 `theme: "today"`). 오늘의 운세 점수는 ETag·`X-Saju-Sandbox-Seed`를 싣는다. 모양은 [today-score.md](today-score.md), [manse.md](manse.md).

## 오류 흉내: `X-Saju-Simulate`

스테이징에만 있다. 풀이 경로(`POST /v1/readings/...`)에서만 본다. health, themes, 토큰 발급 경로는 이 헤더를 무시한다. 토큰 인증을 통과한 뒤에만 적용한다. 토큰이 없거나 틀리면 흉내 값이 있어도 401이다.

| 값 | 응답 |
| --- | --- |
| `rate_limited` | 429 `rate_limited`, `Retry-After: 30` |
| `upstream_error` | 502 `upstream_error` |
| `timeout` | 504 `upstream_timeout` |
| `invalid_model_output` | 502 `invalid_model_output` |
| `slow:<ms>` | 그만큼 기다린 뒤 보통 응답. 5000ms까지만 기다린다 |
| 그 밖의 값 | 400 `invalid_simulate` |

502·504의 코드와 상태는 프로덕션 `reading/service.ts`의 `ReadingError`와 같다(테스트가 두 곳을 비교한다). `rate_limited`는 본문을 읽기 전에 답하고, 나머지 셋은 입력 검증과 차트 계산을 통과한 뒤에 답한다. 그래서 입력이 틀리면 흉내 값이 있어도 400이 먼저다. 없는 주제는 404가 먼저다.

## CORS

`CORS_ALLOW_ORIGINS="*"`는 스테이징에서만 받는다(쿠키가 없고 데모 키가 공개라서). 허용 헤더는 `content-type`, `authorization`, `x-saju-simulate`, `if-none-match`, 노출 헤더는 `X-Saju-Environment`, `X-Saju-Sandbox-Seed`, `ETag`, `Retry-After`. 목록을 적으면 그 출처만 허용한다. 프로덕션 앱은 여전히 `*`를 받지 않는다.

## 골든

`apps/api/fixtures/sandbox-golden.json`에 9건이 있다: 양력+시간(서울), 시간 모름, 음력 윤달, 23:30 자시 경계, 2012년생, 2015년생(미성년 문장으로 바뀜), 해외 경도, 궁합, 미리보기. 건마다 요청, 시드, 응답 본문의 sha256, 기둥 한자를 적는다. 테스트는 응답이 그 값과 같은지, 기둥이 지금의 `calculateChart()`와 같은지 본다.

2012년생은 2027년 세는나이가 16세라 이 저장소의 미성년 기준(15세 미만)에 들지 않는다. 미성년 문장은 2015년생 건이 본다.

일일 풀이의 골든은 `apps/api/fixtures/sandbox-golden-daily.json`에 따로 있다(6건: 사락 미리보기·본편, 시진 子, 시각 모름, 칸을 다 채운 여울이, 윤달). `test/daily.test.ts`가 본다. 다시 만들 때는 `UPDATE_GOLDEN_DAILY=1 npx vitest run test/daily.test.ts`. 같은 테스트가 위의 두 골든 파일(`sandbox-golden.json`, `sandbox-golden-personas.json`)의 sha256이 그대로인지도 본다.

문장 틀이나 계산을 일부러 바꿨을 때만 다시 만든다.

```bash
cd apps/api
npm run golden:staging     # = UPDATE_GOLDEN=1 npx vitest run test/sandbox.test.ts
npx vitest run test/sandbox.test.ts
```

## 빌드와 배포

```bash
cd apps/api
npm run build:staging      # wrangler deploy --dry-run. apps/api/dist-staging/staging.js 를 만든다. 올리지 않는다
grep -c -E 'generativelanguage|generateContent|GEMINI_API_KEY' dist-staging/*.js   # 0이어야 한다
```

배포는 개인 계정에 로그인된 기기에서 한다.

```bash
cd apps/api
npx wrangler deploy --config wrangler.staging.jsonc
npx wrangler secret put API_KEY_SIGNING_SECRET --config wrangler.staging.jsonc   # 값은 프롬프트에 붙여 넣는다
```

KV가 없다. 시크릿은 `API_KEY_SIGNING_SECRET` 하나이고, 넣지 않으면 데모 키만 통한다. `byeolsamak.com` 존에 `api-staging.byeolsamak.com` 커스텀 도메인이 붙는다. `src/staging.ts`에서 `llm/gemini.ts`, `llm/index.ts`, `reading/service.ts`로 닿는 import를 만들지 않는다. `test/sandbox.test.ts`가 import 그래프와 esbuild 번들 양쪽에서 확인한다.
