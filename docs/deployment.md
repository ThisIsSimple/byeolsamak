# 배포

프로덕션은 Cloudflare Worker 둘이다. 저장소는 npm workspaces 모노레포이고, 앱마다 `wrangler.jsonc`가 있다. 다른 서비스가 연동을 시험하는 스테이징 샌드박스(`byeolsamak-api-staging`, https://api-staging.byeolsamak.com)는 세 번째 Worker이고 설정은 `apps/api/wrangler.staging.jsonc`다. 그쪽은 [staging-sandbox.md](staging-sandbox.md).

| | 화면 | Reading API |
| --- | --- | --- |
| 워크스페이스 | `apps/web` | `apps/api` |
| Worker 이름 | `byeolsamak` | `byeolsamak-api` |
| 주소 | https://byeolsamak.com | https://api.byeolsamak.com |
| 내용 | 정적 자산 + `/v1/*`을 API로 넘기는 작은 Worker. `main = worker/index.ts`, `assets.directory = ./dist`, `run_worker_first = ["/v1/*"]`, 서비스 바인딩 `API` → `byeolsamak-api` | `main = src/index.ts`. 자산 없음 |
| 커스텀 도메인 | `routes = [{ pattern: "byeolsamak.com", custom_domain: true }]` | `routes = [{ pattern: "api.byeolsamak.com", custom_domain: true }]` |
| vars | 없음 | `APP_BASE_URL`, `CORS_ALLOW_ORIGINS`, `GEMINI_MODEL`, `GEMINI_THINKING_LEVEL`, `READING_DEADLINE_MS`, `USD_KRW`, 단가 둘 |
| secret | `SAJU_API_KEY`(화면 전용 API 키). 없으면 `/v1/*`이 503 | `GEMINI_API_KEY`(없으면 mock이고 응답 `sample`이 true), `API_KEY_SIGNING_SECRET`(없으면 주제·풀이 경로가 503 `auth_unavailable`) |
| compatibility date | `2026-11-30` | `2026-11-30` |

화면 앞쪽은 별사막과 여울이. 푸터에 yeodam.ai와 같은 사업자 정보와 ‘여담 시리즈’를 적는다. 주소는 별사막의 것(`byeolsamak.com`)이고, 여담의 하위 도메인은 쓰지 않는다.

화면 Worker의 이름은 한 Worker 시절의 `byeolsamak` 그대로다. 커스텀 도메인은 `byeolsamak.com`이다. `www.byeolsamak.com`은 연결하지 않았다.

## 왜 나눴나

처음에는 화면과 `/api/v1`을 한 Worker에 두었다. 같은 출처라 CORS가 필요 없었다. 지금은 Reading API를 별사막 화면 말고 다른 서비스(여담 시리즈의 다른 앱, 토스 미니앱 껍질)에도 제공하려고 `api.byeolsamak.com`으로 떼었다.

- API는 화면과 따로 배포하고 따로 롤백한다. 화면 수정이 API 버전을 바꾸지 않는다.
- 출처가 갈라졌으므로 CORS가 필요하다. 아래 절. 별사막 화면 자신은 같은 출처 `/v1`로 부르고 화면 Worker가 API로 넘기므로 CORS를 타지 않는다.
- **Reading API에는 결제·원장 로직이 없다.** 입력을 받아 차트와 풀이를 돌려주는 일만 한다. 결제가 붙을 자리는 나중의 `apps/web` 쪽 BFF나 별도 앱이다. `apps/api`가 아니다.

커스텀 도메인의 조건은 그대로다. [Workers 커스텀 도메인](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)은 그 존의 네임서버가 Cloudflare에 있어야 한다. `byeolsamak.com`, `api.byeolsamak.com`, `api-staging.byeolsamak.com`은 모두 `byeolsamak.com` 존이다. 첫 배포 때 wrangler가 DNS 레코드와 인증서를 만든다. 그 이름으로 이미 다른 DNS 레코드가 있으면 배포가 멈추니 먼저 지운다.

정적 자산은 [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)다. 화면 Worker의 코드(`apps/web/worker/index.ts`)는 `/v1/*`만 받고, 나머지 경로는 자산이 바로 답한다. `not_found_handling`은 기본값(없는 경로는 404)이다. SPA가 아니고 `index.html`, `read.html`, `compatibility.html` 세 장이다.

## API 경로

`https://api.byeolsamak.com/v1/...`

- `GET /v1/health` (인증 없이 열려 있다)
- `POST /v1/auth/token` (API 키 → 1시간 토큰)
- `GET /v1/themes`, `GET /v1/personas`
- `POST /v1/readings/:theme`, `POST /v1/readings/compatibility`, `POST /v1/readings/daily`

`health`와 `auth/token` 밖의 경로는 `Authorization: Bearer <토큰>`이 있어야 열린다. 키를 내주는 법과 오류 코드는 [production-auth.md](production-auth.md).

`/api/v1/...`은 한 Worker 시절의 경로이고, 전환용 별칭으로 같이 받는다. **웹 전환 후 제거 예정**이다. 지우는 곳은 `apps/api/src/api/app.ts`의 `LEGACY_API_PREFIX` 한 줄과 `packages/contracts`의 상수, 그리고 `apps/web/vite.config.ts`의 `/api` 프록시다.

요청·응답 모양은 `packages/contracts`에 zod 스키마로 있다. 다른 서비스가 이 저장소 밖에서 부를 때도 그 파일이 기준이다.

API는 받은 개인 정보(닉네임, 성별, 생년월일, 시간, 출생지)를 남기지 않고 돌려주지 않는다. 응답과 오류에는 서버가 만든 `requestId`가 있고(헤더 `x-request-id`), 로그에는 그 값만 남는다. 부른 쪽은 자기 손님과 `requestId`를 자기 쪽에서 잇는다. 무엇이 남는지는 [reading-schema.md](reading-schema.md)의 ‘응답과 개인 정보’.

## CORS

API는 Hono `cors()`를 쓰고, 허용 출처는 env `CORS_ALLOW_ORIGINS`(쉼표 구분)다.

- 기본값: `https://byeolsamak.com,http://localhost:5173,http://127.0.0.1:5173`
- 목록에 있는 출처: `Access-Control-Allow-Origin`에 그 출처를 그대로 돌려준다. 프리플라이트(`OPTIONS`)는 204.
- 그 밖의 출처: CORS 헤더가 하나도 붙지 않는다. 브라우저가 응답을 막는다.
- `*`는 받지 않는다. 목록에 적어도 버린다.
- 쿠키를 쓰지 않으므로 `Access-Control-Allow-Credentials`는 켜지 않는다.

다른 서비스가 브라우저에서 부르면 그 출처를 `apps/api/wrangler.jsonc`의 `CORS_ALLOW_ORIGINS`에 더하고 API만 다시 배포한다. 서버에서 부르는 호출에는 Origin이 없어 CORS가 상관없다.

CORS는 브라우저의 규칙이고 접근 제어가 아니다. 호출자를 가리는 일은 API 키 → 토큰 인증이 한다([production-auth.md](production-auth.md)). 호출량 제한(레이트 리밋)은 아직 없다.

## 화면이 API를 찾는 법

화면은 빌드할 때 `VITE_API_BASE_URL`을 읽는다(`apps/web/src/api.ts`).

- 프로덕션 빌드: `apps/web/.env.production`의 `VITE_API_BASE_URL`은 비어 있다. 화면은 같은 출처 `https://byeolsamak.com/v1/...`로 부른다.
- 화면 Worker(`apps/web/worker/index.ts`)가 그 요청을 받아, 시크릿 `SAJU_API_KEY`로 토큰을 받아 붙이고 서비스 바인딩 `API`로 `byeolsamak-api`에 넘긴다. 키와 토큰은 브라우저로 나가지 않는다. 응답의 `x-request-id`는 그대로 돌려준다.
- `VITE_API_BASE_URL`에 `https://api.byeolsamak.com`을 다시 적지 않는다. 그 API는 토큰 없이는 받지 않는다.
- 개발에서는 Vite가 `/v1`과 `/api`를 `http://localhost:3000`으로 넘긴다. 로컬 API는 서명 시크릿이 없으면 인증 없이 열린다.

## 로컬

```bash
npm install
npm test
npm run dev       # API http://localhost:3000 + 화면 http://localhost:5173
```

`.env`는 저장소 루트나 `apps/api/`에 둔다. API가 둘 다 읽는다.

## 빌드와 배포

올리지 않고 묶기만 할 때:

```bash
npm run deploy:api:dry   # apps/api: wrangler deploy --dry-run --outdir dist
npm run deploy:web:dry   # apps/web: vite build 뒤 wrangler deploy --dry-run
```

실제로 올릴 때는 각 앱 폴더에서 한다. wrangler는 그 폴더의 `wrangler.jsonc`를 읽는다.

```bash
npx wrangler login

cd apps/api
npx wrangler deploy
npx wrangler secret put GEMINI_API_KEY          # 처음 한 번
npx wrangler secret put API_KEY_SIGNING_SECRET  # 처음 한 번. 바꾸면 모든 키와 토큰이 무효

cd ../web
npm run build
npx wrangler deploy
npx wrangler secret put SAJU_API_KEY            # 처음 한 번. 화면 전용 키
```

Gemini 키를 아직 안 넣으면 API는 mock으로 동작하고, 화면은 예시 풀이라고 표시한다. `wrangler secret put`은 그 자체로 새 버전을 배포한다. secret은 Worker마다 따로다. `npx wrangler deploy`는 이미 있는 시크릿을 지우지 않는다. 화면 Worker는 서비스 바인딩으로 `byeolsamak-api`를 부르므로 API Worker가 먼저 있어야 한다.

GitHub Actions는 `.github/workflows/deploy.yml`이고 `workflow_dispatch`로만 돈다. 푸시로는 배포하지 않는다. 입력 `target`으로 `api`, `web`, `both`를 고른다. job마다 `npm ci` → `npm test` → 그 워크스페이스 build → 그 앱 폴더에서 `npx wrangler deploy`. `both`는 API를 먼저 올리고 화면을 올린다. 저장소 시크릿 `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`가 필요하다. Gemini 키는 GitHub 시크릿이 아니라 워커 시크릿이다. 배포 명령은 이미 있는 시크릿을 지우지 않는다.

## 주소가 바뀐 이력

- 처음에는 `byeolsamak` Worker 하나가 화면과 `/api/v1`을 같이 서빙했다. 2026-12에 Reading API를 `byeolsamak-api`로 떼었다. 화면 Worker의 이름은 그때 그대로다.
- 2026-12-03에 주소를 여담의 하위 도메인(`saju.yeodam.ai`, `api.saju.yeodam.ai`, `api-staging.saju.yeodam.ai`)에서 `byeolsamak.com`, `api.byeolsamak.com`, `api-staging.byeolsamak.com`으로 옮기고, 옛 커스텀 도메인은 Worker에서 떼었다. 옛 주소는 새 주소로 넘기지 않는다(응답하지 않는다). 토큰의 `iss`도 새 호스트 이름이다. 그 전에 받은 토큰은 통하지 않고, API 키는 그대로 통한다.
- `/api/v1` 별칭은 아직 받는다. `byeolsamak-api` 로그에 `/api/v1` 요청이 없으면 별칭을 지우고 API를 다시 배포한다.

KV: 풀이 캐시 바인딩 `READING_CACHE`는 지금 어느 설정에도 없다. 그래서 프로덕션 캐시는 isolate 메모리와 Workers Cache API(`caches.default`, 데이터센터마다 따로 찬다)다. 옮길 것이 없다. KV를 쓰려면 네임스페이스를 만들어 `apps/api/wrangler.jsonc`에 바인딩한다. 화면 Worker에는 붙이지 않는다. 대시보드에서 예전 `byeolsamak`에 손으로 붙인 바인딩이 있으면 그것만 `byeolsamak-api`로 옮긴다.

## 프리뷰

프로덕션 설정은 커스텀 도메인이 있어 `workers.dev`가 기본으로 꺼진다. 시험 환경은 둘 중 하나로 둔다.

- `workers.dev`: 별도 env에서 `workers_dev: true`.
- `dev.byeolsamak.com`, `api-dev.byeolsamak.com`: 같은 존의 커스텀 도메인. API의 `CORS_ALLOW_ORIGINS`에 프리뷰 화면 출처를 더하고, 화면은 `VITE_API_BASE_URL`을 프리뷰 API로 빌드한다.

프리뷰 URL은 접근 제한을 걸기 전에는 공개다. 프로덕션 커스텀 도메인과 프리뷰를 한 명령에 섞지 않는다.

## 롤백

Worker마다 따로 한다. 각 앱 폴더에서 `npx wrangler deployments list`로 버전을 보고 `npx wrangler rollback`으로 되돌린다. 화면 버전에는 그 버전의 자산 매니페스트가 같이 있다.

화면과 API가 다른 버전일 수 있다. 그래서 API는 응답 필드를 지우거나 뜻을 바꾸지 않고 더하기만 한다. 깨지는 변경은 `/v2`로 낸다. 화면 배포가 퍼지는 동안 HTML과 해시된 자산이 잠시 다른 버전을 볼 수 있다. [Version skew and static assets](https://developers.cloudflare.com/workers/static-assets/routing/version-skew/).

예외 한 번(2026-12): 개인 정보를 돌려주지 않기로 하면서 `/v1` 응답의 `charts[].nickname`과, 계약에 없이 실려 나가던 엔진 차트의 나머지 필드(입력, 날짜, 시각, 대운 등)를 지웠다. 이 변경을 올릴 때는 **화면을 먼저, API를 나중에** 배포한다. 새 화면은 이름을 입력에서 읽으므로 옛 API와도 맞지만, 옛 화면은 `charts[].nickname`을 읽는다. `charts`의 그 밖의 필드를 읽던 외부 호출자에게는 미리 알린다. 같은 변경이 일일 풀이(`charts[0]`의 네 필드, `requestId`), 오류 본문(`requestId`가 붙고 받은 값을 되적지 않는다), 502의 고정 문장에도 든다.

롤백은 KV 데이터나 워커 밖의 자원까지 되돌리지 않는다. [롤백 한계](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).

## 결제 가맹

결제는 여담(yeodam.ai)의 기존 토스페이먼츠 가맹 계약을 쓴다. 가맹을 새로 신청하지 않는다. `byeolsamak.com`은 yeodam.ai와 다른 도메인이지만, 이 계약으로 `byeolsamak.com`에서 결제를 받는 데 문제가 없음을 운영자가 확인했다(2026-12-04). 성공·실패 URL은 `APP_BASE_URL`만 쓴다. 결제 코드는 Reading API에 넣지 않는다.

## 테마 도감

`apps/catalog`은 [별사막 테마 도감](https://theme.byeolsamak.com)을 내는 Worker `byeolsamak-theme`이다. 정적 자산(`dist/`)을 내고, 자산에 없는 `/json`과 `/json/lite`만 Worker(`worker.ts`)가 OpenAPI 3.1 명세로 돌린다. 외부 연동 쪽 에이전트에게는 이 주소를 넘긴다.

- `/json`: 전 경로의 요청·응답 스키마(contracts의 zod에서 만든다), 인증 순서, 오류, 그리고 경로마다 실측 응답 예시와 그 길이·지연·토큰·비용(`x-measured`, 한 표로는 `x-byeolsamak.measurements`). 약 240KB.
- `/json/lite`: 응답 예시 본문을 뺀 판. 스키마와 숫자만 있다. 약 90KB.

예시는 Gemini 실측이다. `apps/catalog/record.ts`가 `fixtures/personas.json`에서 어른 페르소나 하나(궁합은 둘)를 무작위로 골라 `recorded/subject.json`에 적고, 프로덕션과 같은 앱(`createApp`, 모델 설정은 `apps/api/wrangler.jsonc`의 vars)을 이 프로세스에서 돌려 테마 × 캐릭터 × 본편·미리보기와 오늘의 운세 점수를 부른다. 응답은 `apps/catalog/recorded/`에 커밋한다. 빌드(`generate.ts`)는 같은 입력으로 앱을 mock으로 돌려 프롬프트와 응답 스키마를 모으고, 응답은 실측 파일을 싣는다. 입력이 달라졌거나 실측이 없으면 mock 응답을 싣고 화면과 명세에 `mock`이라고 적는다. 실측 뒤에 프롬프트·계산 버전이 바뀌면 빌드가 경고한다.

```bash
GEMINI_API_KEY=… npx tsx apps/catalog/record.ts            # 없는 것만 실측
GEMINI_API_KEY=… npx tsx apps/catalog/record.ts --repick   # 페르소나를 다시 뽑고 전부(34건, 약 1,500원)
GEMINI_API_KEY=… npx tsx apps/catalog/record.ts --force    # 같은 페르소나로 전부
```

실측은 실제 실패도 그대로 겪는다. 검사에 두 번 걸리면 502, 45초를 넘기면 504로 끝나고 그 건은 파일이 생기지 않는다. 다시 실행하면 빠진 것만 부른다. 도감에는 여울이와 공개 승인을 받은 사락의 예시가 실리고, 명세에는 여울이의 예시만 싣는다. 실제 풀이의 캐릭터 권한은 Reading API에서 검사한다.

로컬 확인은 `npm run build -w apps/catalog` 후 `npx wrangler dev`(apps/catalog)로 한다(`/json`은 Worker가 내므로 `vite preview`에서는 열리지 않는다). 배포는 `npm run deploy -w apps/catalog`이다. 도감의 내용은 빌드 시점 기준이므로 테마·캐릭터·계약을 바꿨을 때 다시 배포한다.
