# AGENTS.md

별사막 오아시스 타로(짧은 이름: 별사막)의 기준 문서다. 이 저장소는 990원 사주 서비스의 계산, Reading API, 웹 화면을 npm workspaces 모노레포로 담는다. 주인은 이 기반 위에서 Claude Code CLI로 이어서 만든다. 넓히기보다 구조와 규칙을 지키세요.

## 개요

손님이 여울이에게 대추야자 1알(990원)을 주면, 여울이가 사주를 읽어 준다. 서비스 브랜드는 별사막, 마스코트는 별사막 여울이. 운영은 여담(yeodam.ai) 시리즈 안의 같은 사업이고, 프로덕션 주소는 https://byeolsamak.com 이다. 화면 앞쪽에는 별사막과 여울이만 나오고, 푸터에 사업자 정보와 ‘여담 시리즈’를 적는다. 자리와 결제 가맹 범위는 [docs/deployment.md](docs/deployment.md).

지금 구현된 것은 다음뿐이다.

1. 생년월일시로 사주 JSON을 만든다. 계산 핵심은 npm `manseryeok` 2.0.0 (MIT, KASI 표)이다. 진태양시 프로필에서 교차 검증 다수결과 99.5%가 맞았다.
2. 그 JSON을 모델에 넘겨 주제별 한국어 풀이를 받는다. 모델은 기둥을 계산하지 않는다.
3. Hono API가 Node와 Cloudflare Workers에서 같은 앱을 서빙한다. 프로덕션은 https://api.byeolsamak.com (Worker `byeolsamak-api`). 다른 서비스도 이 API를 부른다. 프로덕션의 주제·풀이 경로는 키 → 토큰 → Bearer 인증이 있어야 열린다([docs/production-auth.md](docs/production-auth.md)).
4. 웹 화면은 `apps/web`이다(Vite, Worker `byeolsamak`, https://byeolsamak.com). Worker는 정적 자산을 내고 `/v1/*`만 받아 서버 쪽에서 토큰을 붙여 Reading API로 넘긴다(`apps/web/worker/index.ts`). 디자인 규칙은 `.claude/skills/byeolsamak-design` 스킬과 [docs/design/DESIGN_BRIEF.md](docs/design/DESIGN_BRIEF.md). 결제와 로그인은 화면에 UI 상태로만 있다.
5. 일일 풀이(`POST /v1/readings/daily`)와 페르소나(기본 `yeoul`, 허용된 클라이언트만 쓰는 private 페르소나)가 있다. [docs/personas.md](docs/personas.md).
6. 스테이징 샌드박스(Worker `byeolsamak-api-staging`, https://api-staging.byeolsamak.com)는 다른 서비스가 연동을 시험하는 자리다. 같은 계산에 모델 없는 문장 틀로 답한다. [docs/staging-sandbox.md](docs/staging-sandbox.md).
7. 만세력(`POST /v1/manse`, 모델 없음)과 용어 풀이(`GET /v1/glossary`, 고정 글). 원국 위에 지장간, 12운성, 12신살, 공망, 합충형파해, 신살, 오행·십성 비율, 신강신약, 대운·세운·월운을 얹는다. 화면은 `apps/web/manse.html`. [docs/manse.md](docs/manse.md).
8. 오늘의 운세 점수(`POST /v1/readings/today-score`). 점수·시간대·닷새 흐름·행운 항목은 엔진이, 문장만 모델이 쓴다. 미리보기는 모델을 부르지 않는다. [docs/today-score.md](docs/today-score.md).

로그인, 결제, 대추야자 원장, 추천, 토스 미니앱은 [docs/ROADMAP.md](docs/ROADMAP.md)에만 있다. 지금 만들지 않는다.

**Reading API에는 결제·원장 로직이 없다.** `apps/api`는 입력을 받아 차트와 풀이를 돌려주는 일만 한다. 결제가 붙을 자리는 나중의 `apps/web` 쪽 BFF나 별도 앱이다. `apps/api`에 넣지 않는다.

만세력 교차 검증 파이프라인(`saju-verify`)은 별도 도구다. 이 저장소에 통째로 넣지 않는다. `fixtures/`는 그 페르소나 59개와 골든 결과의 일부다.

## 아키텍처

```
브라우저 ──▶ apps/web Worker (byeolsamak.com)  ── /v1/* 에 토큰을 붙여 ──▶  apps/api (api.byeolsamak.com)
다른 서비스 ── API 키 → POST /v1/auth/token → Bearer 토큰 ──────────────▶  apps/api

POST /v1/readings/:theme
POST /v1/readings/compatibility
        │  zod 입력                packages/contracts
        ▼
calculateChart()          packages/saju-engine/src/chart.ts
        │  manseryeok. 순수 함수. 네트워크 없음
        ▼
SHA-256 캐시 키           계산 버전 + 프롬프트 버전 + 엔진 + 제공자 + 모델 + 차트
        │
        ├─ hit → 저장된 풀이
        └─ miss
             buildMessages()     apps/api/src/reading/prompts.ts
             LlmProvider         gemini | mock
             zod 스키마          apps/api/src/reading/schema.ts
             간지·오행 검사       apps/api/src/reading/claims.ts
             실패하면 이유를 붙여 1번 재시도

긴 본편(주제에 areas가 있는 본편. 지금은 여섯 주제와 궁합)은 조각으로 나눠 동시에 부른다: opening / areas-a / areas-b / months.
영역 칸은 두 조각이 절반씩 쓴다. 달 표가 없는 주제(natal, christmas-love, santa-gift)와 궁합 본편은 months 조각이 없다. 미리보기는 한 번에 받는다(whole).
조각마다 캐시 키, 스키마, 검사, 재시도가 따로다.   apps/api/src/reading/parts.ts
```

| 경로 | 역할 |
| --- | --- |
| `packages/saju-engine/` | `@byeolsamak/saju-engine`. 입력 → 사주 JSON. manseryeok 의존, 순수 함수. 여기 이외에서 간지를 만들지 않는다 |
| `packages/contracts/` | `@byeolsamak/contracts`. API 요청·응답 zod 스키마와 TS 타입. api와 web이 같이 import한다 |
| `apps/api/src/reading/` | 주제, 프롬프트, 스키마, 사실 검사, 재시도. 검증기들이 보는 글자 범위는 `text.ts`, 달 표가 있는 주제인지는 `themes.ts`의 `hasMonths()` 한 곳. 긴 본편을 어떤 조각으로 받는지는 `themes.ts`의 `partsOf()`, 영역 조각이 어느 칸을 쓰는지는 `areasOfPart()`, 조각을 풀이의 칸으로 옮기고 잇는 일은 `parts.ts` |
| `apps/api/src/llm/` | `LlmProvider`. Gemini와 mock |
| `apps/api/src/cache/` | 메모리 캐시, Cloudflare KV 어댑터, 해시 키 |
| `apps/api/src/api/app.ts` | Hono 앱. 런타임 의존 없음. `/v1`, 전환용 `/api/v1`, CORS |
| `apps/api/src/api/auth.ts`, `apps/api/src/auth/live.ts` | 프로덕션 인증. API 키(`bsk_live_<clientId>_<서명>`) → `POST /v1/auth/token` → 1시간 토큰 → `Authorization: Bearer`. DB 없이 Worker 시크릿 `API_KEY_SIGNING_SECRET` 하나로 서명·검증한다 |
| `packages/saju-engine/src/manse.ts`, `today-score.ts`, `tables.ts` | 만세력(`calculateManse()`), 오늘의 운세 점수(`calculateTodayScore()`), 지장간·12운성·신살·관계 표. 간지는 만들지 않고 표만 찾는다 |
| `packages/saju-engine/src/pair.ts` | 궁합의 두 사람 사이(`calculatePair()`). 두 원국의 글자를 한 쌍씩 짝지어 관계 표를 찾는다. 두 차트를 합쳐 세지 않는다. [docs/compatibility-pair.md](docs/compatibility-pair.md) |
| `apps/api/src/today-score/` | 오늘의 운세 점수의 행운 표(`lucky.ts`), 문장 스키마·검사·문장 틀(`today-score.ts`, 샌드박스도 쓴다), 프롬프트, 서비스 |
| `apps/api/src/content/` | 용어 풀이 114편. 손님마다 바뀌지 않는 고정 글 |
| `apps/api/src/reading/personas.ts` | 페르소나 등록부. 말투는 `persona-voice.ts`, 전용 검사는 `persona-checks.ts`. 일일 풀이는 `daily*.ts` |
| `apps/api/src/sandbox/`, `apps/api/src/staging.ts` | 스테이징 샌드박스 앱과 그 Worker 엔트리. 모델 코드(`llm/`, `reading/service.ts`)를 import하지 않는다 |
| `apps/api/src/node.ts` | Node 서버. `.env`를 읽는다 |
| `apps/api/src/index.ts` | Workers `fetch` 핸들러 |
| `apps/api/src/eval/run.ts` | `npm run eval`. 리포트는 `apps/api/reports/` |
| `apps/web/` | 화면. `index.html`, `read.html`, `compatibility.html`, `src/`, `public/`. `worker/`는 `/v1/*`을 API로 넘기는 Worker |
| `fixtures/` | 페르소나 18명과 manseryeok 기대 기둥, 그 로더 `load.ts` |
| `docs/` | 상품, 계산 규칙, 스키마, 배포, 디자인, 로드맵 |

패키지는 빌드 단계 없이 TS 소스를 그대로 export한다. Vite, wrangler, tsx, vitest가 바로 읽는다. pnpm으로 바꾸지 않는다.

API 경로는 `/v1/...`이다. `/api/v1/...`은 한 Worker 시절의 전환용 별칭이고, 웹이 새 주소로 옮긴 것을 확인한 뒤 지운다.

캐시 키에는 `CALC_VERSION`, `PROMPT_VERSION`, `ENGINE`이 들어간다. `CALC_VERSION`과 `ENGINE`은 `packages/saju-engine/src/version.ts`, `PROMPT_VERSION`은 `apps/api/src/version.ts`에 있다. 차트 모양, 프롬프트, 라이브러리 버전을 바꾸면 해당 값을 올린다. 파일을 옮기기만 했으면 올리지 않는다.

## 명령

```bash
npm install
npm test                 # 전 워크스페이스 vitest. 키 불필요
npm run typecheck        # 전 워크스페이스
npm run dev              # API http://localhost:3000 + 화면 http://localhost:5173
npm run dev:api          # API만
npm run dev:web          # 화면만
npm start                # API (watch 없음)
npm run build            # apps/web/dist, API 번들 확인(apps/api/dist)
npm run deploy:api:dry   # wrangler --dry-run. 올리지 않는다
npm run deploy:web:dry
LLM_PROVIDER=mock npm run eval
```

Gemini 실측은 README의 명령을 그대로 쓴다. 키가 없는데 `LLM_PROVIDER=gemini`이면 eval은 종료한다.

한 워크스페이스만 돌릴 때는 `npm test -w apps/api`처럼 `-w`를 쓴다. API Worker 번들은 `apps/api/src/index.ts`만 들어가면 된다. `node.ts`, `env.ts`, `eval/`은 Node 전용이라 워커 엔트리에서 import하지 않는다. 화면은 `apps/web`이고 `npm run build`가 `apps/web/dist`를 만든다. 프로덕션 Worker는 둘이고(`byeolsamak-api`, `byeolsamak`) 설정은 각 앱의 `wrangler.jsonc`다. 스테이징 샌드박스(`byeolsamak-api-staging`)의 설정은 `apps/api/wrangler.staging.jsonc`다. 배포 방식은 [docs/deployment.md](docs/deployment.md).

## 규칙

- 모델에게 연주·월주·일주·시주·오행 개수·대운·세운·월운을 계산하게 하지 않는다. `calculateChart()` 결과를 프롬프트에 넣고, 그 값만 인용하게 한다.
- 풀이 JSON의 `factLine`은 서버가 만든 문자열과 같아야 한다. 한자 간지는 차트 허용 목록 안에 있어야 한다. `연주`·`월주`·`일주`·`시주` 바로 뒤의 간지는 한자든 한글(`일주 을사`)이든 그 사람의 원국과 같아야 한다. 오행 개수는 `오행 목 N 화 N 토 N 금 N 수 N`, `목 N개, 화 N개, …`, `목이 N개` 어느 꼴이든 차트와 같아야 한다. 이 검사는 맞는 문장을 거절하지 않는 쪽으로 둔다(`시주는 정해지지 않았어요`, `일주가 정미년을 만나면`, `금 기운은 6개월`은 주장이 아니다). 무엇을 주장으로 읽는지는 [docs/reading-schema.md](docs/reading-schema.md). 틀리면 한 번 재시도하고, 또 틀리면 502다. 502의 message는 고정 문장이고, 검증 사유는 로그(`reading_invalid`)에만 남긴다.
- Gemini 호출은 `responseMimeType: application/json`과 zod에서 만든 `responseSchema`를 같이 보낸다. 검증 전에 `content`→`body` 같은 별칭을 고친다. 기본 모델은 `gemini-4-hydrogen`이고, 유료 단가는 입력 $1.50, 출력 $7.50 / 100만 토큰이다.
- 2027년 세는나이가 15세 미만이면 연애, 크리스마스 연애, 돈·일의 투자·계약을 친구·가족·공부·용돈으로 바꾼다. 그 표현이 본문에 남으면 재시도한다.
- 페르소나 `santa`(산타 할아버지, public)는 여울이의 규칙에 `SANTA_RULES`를 더한다. 산타의 목소리는 `intro`(웃음 + 메리 크리스마스 인사 + 🎄 하나)와 `outro`에만 있고 본문은 해요체 풀이다. 화면에서는 `santa-gift` 입력 화면에서만 고를 수 있다(`WEB_PERSONAS`). [docs/personas.md](docs/personas.md).
- `santa-gift`(산타 선물 확인서)도 `크리스마스` 줄의 올해 세운·월운을 근거로 쓴다(`hasChristmas()`). 손님이 올해 한 일은 모르므로 한 일을 단정하지 않고, 나쁜 사람·선물 못 받음 같은 판정과 실물·돈·당첨 약속을 하지 않는다. 지시문에는 여울이 같은 페르소나 이름을 넣지 않는다(사락 프롬프트 검사). 2027 세운은 `새해 소원` 칸에서만 말한다. 프롬프트는 `personas.test.ts`의 `SANTA_PROMPTS_SHA256`으로 따로 고정한다.
- `christmas-love`의 근거는 2027 세운이 아니라 2026년 12월 24·25일이 드는 세운(丙午)과 월운(庚子)이다. `facts.ts`의 `크리스마스` 줄이 엔진 값(`fortune2027.previousJeol`, `tenGods2027`)으로 적는다. 이틀의 일진은 싣지 않고, 이틀의 차이를 간지로 설명하지 않게 한다.
- 2027 달별 칸은 `keyword`, `score`, `body`다. 본편의 `body`는 4문장(흐름 2문장 + 해 볼 일 2문장)이다. `areas` 없이 한 번에 받는 본편을 새로 만들면 그때는 조언 한 문장이다. 절기와 간지, 십신 이름을 달별 문장에 적지 않는다. 본문은 해요체다. intro는 손님마다 다르게 연다.
- 긴 본편은 길게 읽어 준다는 것이 상품의 약속이다. 여섯 주제와 궁합의 본편이 모두 긴 본편이다: 달 표가 있는 `new-year-2027`, `love-2027`, `money-work-2027`은 약 5,000자, `natal`은 약 3,500자, `christmas-love`는 약 3,000자, `santa-gift`는 약 3,000자(Gemini 2건에서 3,445~3,464자를 확인한 어림), 궁합은 약 4,000자. 조각(`opening`: 여는 말·열쇠말·총평·타고난 결·행운, `areas-a`·`areas-b`: 영역 칸을 절반씩, `months`: 열두 달·좋은 때와 조심할 때)을 동시에 부른다. 달 표가 없는 두 주제와 궁합은 `months` 조각이 없다. 궁합의 `opening`은 `타고난 결` 대신 `두 사람의 결`(id `people`, 사람마다 따로)을 쓴다. 한 번에 받으면 시한 45초에 닿는다. 칸의 `id`와 제목은 서버가 붙이고, 칸마다 `basis`(근거 한 줄)를 받는다. 스키마는 칸 길이의 아래쪽도 본다. 한 조각이 실패해도 통과한 조각은 캐시에 남아, 다시 부르면 실패한 조각만 새로 받는다. 미리보기는 한 번에 받는다. Gemini 실측(2026-12-04, 프롬프트 9, 주제마다 본편 18건)은 지연 중앙값 17~24초, 건당 달 표가 있는 주제 약 155원, 없는 주제 약 90~115원이다. 영역 칸을 한 조각으로 받던 때는 재시도가 든 건이 40초 안팎까지 가서 시한에 닿았다. 두 조각으로 나눈 뒤로는 가장 느린 `months` 조각이 다시 받은 건도 37초 안에 끝났다. 숫자와 실패한 건은 [docs/reading-schema.md](docs/reading-schema.md)의 ‘긴 본편’.
- 기본 풀이(여울이)의 본문은 쉬운 말로 쓴 사람 이야기다. 근거(용어와 간지)는 칸마다의 `basis` 한 줄에만 한글로 적고, 본문에는 한자와 사주 용어(일간, 일주, 십신 이름, 세운, 월운, 원국, 오행 등)를 쓰지 않는다. 칸의 첫 문장은 손님이 알아볼 구체적인 모습으로 연다. 그 장면을 고를 일상의 자리는 서버가 손님마다 다른 묶음으로 `[자리]`에 건넨다(`prompts.ts`의 `MOMENTS`). 규칙에 장면이나 문장의 보기를 적으면 모델이 모든 손님에게 그 보기를 옮겨 쓰므로 적지 않는다. 프롬프트의 [사실]도 한글 읽기로만 적고(한자는 `factLine`에만 있다), 십신을 묶음별로 센 `십신 분포` 줄을 서버가 적어 준다. 규칙은 `persona-voice.ts`의 `YEOUL_RULES`, 검사는 `plain.ts`(한자, 좁게 잡은 용어 목록, `basis`에 적힌 한글 간지가 차트에 있는지)다. 용어 목록은 일반어와 겹치는 말(상관, 편인, 연주, 인성, 대운)을 빼고 좁게 둔다. 이 검사는 모델이 쓴 기본 풀이에만 돌고, 사락과 스테이징 샌드박스의 문장 틀은 받지 않는다.
- 여울이 말투는 intro와 outro에만 둔다. 본문은 해요체의 풀이다. 노란 털, 초록 옷으로 여울이를 그리지 않는다. 화면의 앞 이름은 별사막과 여울이. 여담은 푸터의 시리즈 표기이고, 상품 이름이 아니다. 자세한 말은 [docs/product.md](docs/product.md).
- 화면의 공개 오리진은 `APP_BASE_URL`이다. 프로덕션 값은 https://byeolsamak.com. API는 https://api.byeolsamak.com 이다. 프로덕션 화면은 같은 출처 `/v1`로 부르고(`apps/web/.env.production`의 `VITE_API_BASE_URL`은 비어 있다), 화면 Worker가 서버 쪽에서 토큰을 붙여 API로 넘긴다. 브라우저에 API 키나 토큰을 두지 않는다. 프로덕션 API의 CORS는 `CORS_ALLOW_ORIGINS`(쉼표 구분)에 적힌 출처만 허용한다. 기본값은 `https://byeolsamak.com,http://localhost:5173,http://127.0.0.1:5173`. 그 밖의 출처에는 CORS 헤더를 붙이지 않는다. `*`는 쓰지 않는다(스테이징 샌드박스만 예외다: 쿠키가 없고 데모 키가 공개라 `*`를 받는다).
- 계산 기본값은 진태양시 + 자정 일 경계 + 한국 과거 표준시/서머타임이다. 진태양시를 꺼도 과거 표준시는 유지된다. `birthplace`는 모든 경로에서 선택이고, 없으면 진태양시를 끈 것과 같이 동경 135도 평균시로 읽는다(차트 `input.birthplace`는 `null`, `caveats`에 그 전제). `raw`(입력을 무조건 UTC+9로 읽는 모드)는 제공하지 않는다. 규칙은 [docs/manseryeok.md](docs/manseryeok.md).
- 새 캠페인, 결제, 회원, DB를 이 단계에서 붙이지 않는다. 붙일 때도 `apps/api`에는 결제·원장 로직을 넣지 않는다.
- 비밀 값을 로그, 테스트, 커밋, 프롬프트 예시에 넣지 않는다.
- Reading API는 받은 개인 정보(닉네임, 성별, 생년월일, 시간, 출생지)를 남기지도 돌려주지도 않는다. 다른 서비스가 삭제 요청을 받았을 때 이쪽에 지울 것이 없어야 한다. 응답의 `charts`는 `chartView()`(`apps/api/src/api/app.ts`)가 고른 계산 결과(`pillars`, `elements`, `caveats`, `uncertain`)뿐이고, 엔진의 `Chart`를 통째로 싣지 않는다. 요청을 가리키는 값은 서버가 만든 `requestId`(본문과 `x-request-id` 헤더)다. 부른 쪽이 보낸 ID는 쓰지 않는다. 로그에는 `requestId`와 사건만 남긴다. 오류 문장, caveat, 로그에 받은 값이나 네 기둥을 되적지 않는다(`ChartError.publicMessage`, `inputError()`, `logReason`). 닉네임은 풀이 문장 안에서만 나오고, 캐시에는 닉네임 대신 손님 라벨이 든 풀이가 해시 키로 들어간다. 일일 풀이, 인증 오류, 스테이징 샌드박스, 화면 Worker의 오류도 같은 규칙을 따른다(샌드박스 풀이의 `requestId`만 시드에서 만든다. 같은 요청에 같은 바이트를 돌려주기 위해서다).

## 주제를 추가하는 법

테마별 제공자·모델 및 한 번에 받는 풀이의 섹션은 같은 파일의 `READING_SETTINGS`에서 지정한다. 공통 모델은 Gemini `gemini-4-hydrogen`이다. [모델과 섹션 설정 예시](docs/reading-schema.md#테마별-모델과-섹션-설정)

1. `apps/api/src/reading/themes.ts`의 `THEME_IDS`와 `THEMES`에 id, 제목, `months`, 지시문을 넣는다. 2027년처럼 달력이 필요하면 `months: true`. 본편은 긴 본편으로 판다: `areas`(영역 칸의 id, 제목, 볼 것)와 `childAreas`(15세 미만의 칸. 제목과 볼 것에 연애·투자·계약 낱말을 쓰지 않는다), Gemini 실측으로 잰 `approxChars`를 넣는다. 칸 제목은 점수 게이지의 이름표가 되므로 여섯 글자 안팎으로 짓는다. 2027년 한 해의 풀이가 아니면 `long`에 열쇠말·총평·해 볼 일·근거 줄 보기의 말을 적는다. `areas`를 빼면 한 번에 받는 짧은 본편이 된다.
2. 스키마 필드가 늘어나야 하면 `apps/api/src/reading/schema.ts`만 수정한다. 주제마다 스키마 파일을 만들지 않는다. 화면이 읽는 필드가 바뀌면 `packages/contracts`도 맞춘다.
3. `apps/api/src/llm/mock.ts`가 그 주제의 유효한 JSON을 내는지 맞춘다. mock은 품질 표본이 아니라 키 없이 스키마와 사실 검사를 통과시키는 스텁이다.
4. 프롬프트에 간지를 새로 만들라는 문장을 넣지 않는다. 원국 라벨(연주·월주·일주·시주)은 그 사람의 원국에만 붙인다.
5. `npm test`와 `LLM_PROVIDER=mock npm run eval`이 통과해야 한다.

궁합은 주제가 아니라 `POST /v1/readings/compatibility`다(`THEME_IDS`에 없다). 본편은 긴 본편이고 칸은 `themes.ts`의 `PAIR_LONG`이 정한다(`longThemeOf('compatibility')`). 두 차트를 평균내지 않는다. 두 사람 사이의 관계는 `calculatePair()`가 계산해 프롬프트의 `[두 사람 사이]`와 응답의 `pair`에 싣고, 모델은 그 값만 인용한다(근거 줄은 `checkPairClaims`가 본다). 궁합의 프롬프트·검사를 고치면 `COMPATIBILITY_PROMPT_VERSION`(`apps/api/src/version.ts`)만 올리고, `pair.ts`의 규칙을 고치면 `CALC_VERSION`을 올린다. 손님은 두 사람의 사이를 `relationship`(`lover`, `friend`, `family`, `coworker`)으로 고를 수 있고 선택이다. 지시문 한 줄(`PAIR_RELATIONSHIP_LINES`)만 바뀌고 칸과 계산은 같다. `lover`는 두 사람이 모두 2027년 세는나이 21세 이상일 때만, `coworker`는 15세 미만이 없을 때만 본다(`pairRelationshipOf`). 받은 값이라 응답과 로그에 남기지 않는다. [docs/compatibility-pair.md](docs/compatibility-pair.md).

일일 풀이도 주제가 아니라 `POST /v1/readings/daily`다. `THEME_IDS`와 `GET /v1/themes`에 넣지 않는다(화면이 버튼으로 그리지 않는다). 이 경로에서만 `gender`, `nickname`이 선택이고(`birthplace`는 모든 경로에서 선택) `time` 대신 시진(`hourBranch`)을 받는다. 그날의 일진과 오행(`today`)은 `calculateToday()`가, 원국은 `calculateDailyChart()`가 만든다. 대운은 계산하지 않는다. `line` 60자, `body` 200자를 넘으면 자르지 않고 한 번 다시 받고, 또 넘으면 502다. 프롬프트를 고치면 `DAILY_PROMPT_VERSION`(`apps/api/src/version.ts`)만 올린다. 모양은 [docs/reading-schema.md](docs/reading-schema.md).

‘오늘의 운세’는 웹에서 고르는 별도 상품(`today-fortune`)이다. `publicThemes`에 표시하고 `POST /v1/readings/today-fortune`이 원국·일진과 일정으로 전용 응답을 낸다. `THEME_IDS`는 일반 풀이 스키마를 쓰는 여섯 주제의 목록이다. 새 상품의 프롬프트 버전은 `TODAY_FORTUNE_PROMPT_VERSION`이다. 입력과 응답은 [오늘의 운세](docs/backend/today-fortune.md)를 본다.

점신식 ‘오늘의 운세 점수’(`POST /v1/readings/today-score`, 무료 미리보기가 있는 점수판)와 만세력(`POST /v1/manse`)도 주제가 아니다. 오늘의 운세 점수의 프롬프트·검사·행운 표·문장 틀을 고치면 `TODAY_SCORE_PROMPT_VERSION`만 올린다. 점수 함수나 만세력 표를 고치면 `CALC_VERSION`을 올린다. 모델에게 점수를 매기거나 행운 항목을 고르게 하지 않는다.

## 테스트

- `packages/saju-engine/test/calc.test.ts`는 `fixtures/golden.json`과 기둥, 대운 방향, 대운수, 양력 날짜를 비교한다. 진태양시를 끈 경우와 야자시 세 관법도 본다.
- `apps/api/test/reading.test.ts`는 스키마, 거짓 간지 거절, 재시도 한 번, 두 번째 실패, HTTP, 캐시 히트를 본다. 재시도·시한·캐시 같은 서비스의 동작은 한 번에 받는 풀이(미리보기)로 본다. 본편은 조각으로 받으므로 정해 둔 응답 하나로는 통과하지 못한다.
- `apps/api/test/parts.test.ts`는 긴 본편을 본다: 주제마다 조각이 셋인지 넷인지, 영역 칸이 두 조각에 절반씩 가는지, 조각을 동시에 부르는지, 칸의 순서와 제목, 조각별 재시도, 한 조각이 실패했을 때 나머지가 캐시에 남는지, 어린 손님의 영역 칸과 그 제목에 어른 낱말이 없는지, 주제별 문구, 응답의 `outline`. 여섯 주제와 궁합 × 어른·어린 손님의 mock 조각이 스키마와 검사를 통과하는지도 여기서 본다.
- `apps/api/test/http.test.ts`는 `/v1`과 `/api/v1` 별칭, 응답이 contracts 스키마와 맞는지, CORS 허용 출처와 거부 출처를 본다. 응답·오류·로그·캐시에 받은 개인 정보가 없는지도 여기서 본다(`personal data`). 응답에 필드를 더하면 이 테스트가 먼저 막는다.
- `apps/api/test/daily.test.ts`와 `packages/saju-engine/test/daily.test.ts`는 일일 풀이(프로덕션 앱과 샌드박스), 시진으로 세운 시주, 없는 음력 날짜의 400, 일일 풀이의 캐시 키와 골든(`apps/api/fixtures/sandbox-golden-daily.json`)을 본다.
- `packages/saju-engine/test/manse.test.ts`는 만세력과 오늘의 운세 점수를, `apps/api/test/today-score.test.ts`는 `/v1/manse`·`/v1/readings/today-score`·`/v1/glossary`(응답 모양, 개인 정보, 재시도, 캐시, 인증, 샌드박스, 용어 풀이의 길이·말투·빠진 낱말)를 본다.
- `packages/saju-engine/test/pair.test.ts`와 `apps/api/test/pair.test.ts`는 궁합의 두 사람 사이를 본다: 알려진 짝, 사람을 바꾸면 거울처럼 바뀌는지, 두 사람에 걸친 삼합을 만들지 않는지, 시간 모름·갈리는 기둥을 빼는지, 채움의 문턱, `[두 사람 사이]`에 한자가 없는지, 근거 줄 검사, 응답의 `pair`.
- `apps/api/test/relationship.test.ts`는 궁합의 `relationship`을 본다: 지시문 줄과 그 해시, 어린 손님이 든 쌍과 연인의 성인 기준, 연애 낱말 검사, 캐시가 갈리는지, 값을 되돌려 적지 않는지, 샌드박스.
- `apps/api/test/live-auth.test.ts`는 프로덕션의 키 → 토큰 → Bearer 인증을, `apps/api/test/personas.test.ts`는 페르소나 등록부·권한·사락 검사와 기본 풀이의 프롬프트 해시(다섯 주제, 산타 선물, 궁합을 따로)를, `apps/api/test/sandbox.test.ts`는 스테이징 샌드박스와 그 골든을 본다. `apps/web/test/worker.test.ts`는 화면 Worker가 `/v1/*`을 넘기는 방식을 본다.
- 샌드박스 골든(`apps/api/fixtures/sandbox-golden*.json`)의 `expect`는 손으로 고치지 않는다. 응답 모양이나 계산 버전을 일부러 바꿨을 때 `UPDATE_GOLDEN=1 npx vitest run test/sandbox.test.ts test/personas.test.ts`, `UPDATE_GOLDEN_DAILY=1 npx vitest run test/daily.test.ts`로 다시 만들고, `daily.test.ts`가 적어 둔 두 파일의 해시를 같이 고친다.
- 화면은 스크린샷으로 본다. 방법은 `byeolsamak-design` 스킬의 검증 절.
- 골든값을 바꿀 때는 saju-verify를 따로 돌린 결과로만 바꾼다. 기억으로 기둥을 고치지 않는다.
- eval 리포트의 mock 숫자는 Gemini 실측이 아니다. 배너를 지우지 않는다.

## 비밀

- 키는 `.env`(저장소 루트 또는 `apps/api/`) 또는 Workers secret에만 둔다. Worker 시크릿은 `byeolsamak-api`의 `GEMINI_API_KEY`·`API_KEY_SIGNING_SECRET`, `byeolsamak`(화면)의 `SAJU_API_KEY`다. 발급한 API 키(`bsk_live_…`)와 서명 시크릿을 문서, 테스트, 커밋에 적지 않는다. 시크릿을 바꾸면 모든 키와 토큰이 무효가 된다. `.env`는 gitignore다. `.env.example`의 키는 빈 칸이다. `apps/web/.env.production`은 공개 값(`VITE_API_BASE_URL`)만 담고 커밋한다. `VITE_`로 시작하는 값은 브라우저에 그대로 나가므로 비밀을 넣지 않는다.
- Gemini 호출은 `x-goog-api-key` 헤더를 쓴다. 키를 쿼리스트링에 붙이지 않는다.
- 오류 본문을 자를 때도 키를 로그에 찍지 않는다.
- `loadDotEnv()`는 이미 있는 환경 변수를 덮지 않는다.

## 고칠 때

계산 규칙을 바꾸면 차트 JSON이 바뀌고 캐시가 깨져야 한다. `CALC_VERSION`(`packages/saju-engine/src/version.ts`)을 올린다. 프롬프트 문장만 바꾸면 `PROMPT_VERSION`(`apps/api/src/version.ts`)을 올린다. 궁합만의 프롬프트(`[두 사람 사이]`, 궁합 지시문, 근거 줄 검사)는 `COMPATIBILITY_PROMPT_VERSION`이다. `manseryeok`을 올리면 `ENGINE`과 골든 테스트를 함께 본다.
