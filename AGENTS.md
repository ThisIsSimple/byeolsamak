# AGENTS.md

별사막 오아시스 타로(짧은 이름: 별사막)의 기준 문서다. 이 저장소는 990원 사주 서비스의 계산과 HTTP API만 담는다. 주인은 이 기반 위에서 Claude Code CLI로 이어서 만든다. 넓히기보다 구조와 규칙을 지키세요.

## 개요

손님이 여울이에게 대추야자 1알(990원)을 주면, 여울이가 사주를 읽어 준다. 서비스 브랜드는 별사막, 마스코트는 별사막 여울이. 운영은 여담(yeodam.ai) 시리즈 안의 같은 사업이고, 프로덕션 주소는 https://saju.yeodam.ai 이다. 화면 앞쪽에는 별사막과 여울이만 나오고, 푸터에 사업자 정보와 ‘여담 시리즈’를 적는다. 자리와 결제 가맹 범위는 [docs/deployment.md](docs/deployment.md).

지금 구현된 것은 다음뿐이다.

1. 생년월일시로 사주 JSON을 만든다. 계산 핵심은 npm `manseryeok` 2.0.0 (MIT, KASI 표)이다. 진태양시 프로필에서 교차 검증 다수결과 99.5%가 맞았다.
2. 그 JSON을 모델에 넘겨 주제별 한국어 풀이를 받는다. 모델은 기둥을 계산하지 않는다.
3. Hono API가 Node와 Cloudflare Workers에서 같은 앱을 서빙한다.

화면, 로그인, 결제, 대추야자 원장, 추천, 토스 미니앱은 [docs/ROADMAP.md](docs/ROADMAP.md)에만 있다. 지금 만들지 않는다.

만세력 교차 검증 파이프라인(`saju-verify`)은 별도 도구다. 이 저장소에 통째로 넣지 않는다. `fixtures/`는 그 페르소나 59개와 골든 결과의 일부다.

## 아키텍처

```
POST /api/v1/readings/:theme
POST /api/v1/readings/compatibility
        │  zod 입력
        ▼
calculateChart()          src/calc/chart.ts
        │  manseryeok. 순수 함수. 네트워크 없음
        ▼
SHA-256 캐시 키           계산 버전 + 프롬프트 버전 + 엔진 + 제공자 + 모델 + 차트
        │
        ├─ hit → 저장된 풀이
        └─ miss
             buildMessages()     src/reading/prompts.ts
             LlmProvider         gemini | mock
             zod 스키마          src/reading/schema.ts
             간지·오행 검사       src/reading/claims.ts
             실패하면 이유를 붙여 1번 재시도
```

| 경로 | 역할 |
| --- | --- |
| `src/calc/` | 입력 → 사주 JSON. 여기 이외에서 간지를 만들지 않는다 |
| `src/reading/` | 주제, 프롬프트, 스키마, 사실 검사, 재시도 |
| `src/llm/` | `LlmProvider`. Gemini와 mock |
| `src/cache/` | 메모리 캐시, Cloudflare KV 어댑터, 해시 키 |
| `src/api/app.ts` | Hono 앱. 런타임 의존 없음 |
| `src/node.ts` | Node 서버. `.env`를 읽는다 |
| `src/index.ts` | Workers `fetch` 핸들러 |
| `src/eval/run.ts` | `npm run eval` |
| `fixtures/` | 페르소나 15명과 manseryeok 기대 기둥 |
| `docs/` | 상품, 계산 규칙, 스키마, 로드맵 |

캐시 키에는 `src/version.ts`의 `CALC_VERSION`, `PROMPT_VERSION`, `ENGINE`이 들어간다. 차트 모양, 프롬프트, 라이브러리 버전을 바꾸면 셋을 함께 올린다.

## 명령

```bash
npm install
npm test                 # vitest. 키 불필요
npm run typecheck
npm run dev              # http://localhost:3000
npm start
npm run build
npm run deploy:dry
LLM_PROVIDER=mock npm run eval
```

Gemini 실측은 README의 명령을 그대로 쓴다. 키가 없는데 `LLM_PROVIDER=gemini`이면 eval은 종료한다.

Workers 번들은 `src/index.ts`만 들어가면 된다. `src/node.ts`, `src/env.ts`, `src/eval/`는 Node 전용이라 워커 엔트리에서 import하지 않는다. 화면은 `web/`이고 `npm run build`가 `dist/client`를 만든다. 배포 방식은 [docs/deployment.md](docs/deployment.md).

## 규칙

- 모델에게 연주·월주·일주·시주·오행 개수·대운·세운·월운을 계산하게 하지 않는다. `calculateChart()` 결과를 프롬프트에 넣고, 그 값만 인용하게 한다.
- 풀이 JSON의 `factLine`은 서버가 만든 문자열과 같아야 한다. 본문의 한자 간지는 차트 허용 목록 안에 있어야 한다. `오행 목 N 화 N 토 N 금 N 수 N`이 있으면 개수가 차트와 같아야 한다. 틀리면 한 번 재시도하고, 또 틀리면 502다.
- Gemini 호출은 `responseMimeType: application/json`과 zod에서 만든 `responseSchema`를 같이 보낸다. 검증 전에 `content`→`body` 같은 별칭을 고친다. 기본 모델은 `gemini-3.8-flash`이고, 2026-12-31까지 소개 단가는 입력 $0.75, 출력 $3.75 / 100만 토큰이다.
- 2027년 세는나이가 15세 미만이면 연애, 크리스마스 연애, 돈·일의 투자·계약을 친구·가족·공부·용돈으로 바꾼다. 그 표현이 본문에 남으면 재시도한다.
- 2027 달별 칸은 `keyword`, `score`, 조언 한 문장이다. 절기와 간지를 달별 문장에 다시 적지 않는다. 본문은 해요체다. intro는 손님마다 다르게 연다.
- 여울이 말투는 intro와 outro에만 둔다. 본문은 해요체의 풀이다. 노란 털, 초록 옷으로 여울이를 그리지 않는다. 화면의 앞 이름은 별사막과 여울이. 여담은 푸터의 시리즈 표기이고, 상품 이름이 아니다. 자세한 말은 [docs/product.md](docs/product.md).
- 공개 오리진은 `APP_BASE_URL`이다. 프로덕션 값은 https://saju.yeodam.ai. 브라우저는 이 주소와 같은 출처로 붙인다. CORS를 열 때는 이 오리진만 허용한다. `*`는 쓰지 않는다. byeolsamak.com은 프로덕션 주소가 아니다.
- 계산 기본값은 진태양시 + 자정 일 경계 + 한국 과거 표준시/서머타임이다. 진태양시를 꺼도 과거 표준시는 유지된다. `raw`(입력을 무조건 UTC+9로 읽는 모드)는 제공하지 않는다. 규칙은 [docs/manseryeok.md](docs/manseryeok.md).
- 새 캠페인, 결제, 회원, DB를 이 단계에서 붙이지 않는다.
- 비밀 값을 로그, 테스트, 커밋, 프롬프트 예시에 넣지 않는다.

## 주제를 추가하는 법

1. `src/reading/themes.ts`의 `THEME_IDS`와 `THEMES`에 id, 제목, `months`, 지시문을 넣는다. 2027년처럼 달력이 필요하면 `months: true`.
2. 스키마 필드가 늘어나야 하면 `src/reading/schema.ts`만 수정한다. 주제마다 스키마 파일을 만들지 않는다.
3. `src/llm/mock.ts`가 그 주제의 유효한 JSON을 내는지 맞춘다. mock은 품질 표본이 아니라 키 없이 스키마와 사실 검사를 통과시키는 스텁이다.
4. 프롬프트에 간지를 새로 만들라는 문장을 넣지 않는다. 원국 라벨(연주·월주·일주·시주)은 그 사람의 원국에만 붙인다.
5. `npm test`와 `LLM_PROVIDER=mock npm run eval`이 통과해야 한다.

궁합은 주제가 아니라 `POST /api/v1/readings/compatibility`다. 두 차트를 평균내지 않는다.

## 테스트

- `test/calc.test.ts`는 `fixtures/golden.json`과 기둥, 대운 방향, 대운수, 양력 날짜를 비교한다. 진태양시를 끈 경우와 야자시 세 관법도 본다.
- `test/reading.test.ts`는 스키마, 거짓 간지 거절, 재시도 한 번, 두 번째 실패, HTTP, 캐시 히트를 본다.
- 골든값을 바꿀 때는 saju-verify를 따로 돌린 결과로만 바꾼다. 기억으로 기둥을 고치지 않는다.
- eval 리포트의 mock 숫자는 Gemini 실측이 아니다. 배너를 지우지 않는다.

## 비밀

- 키는 `.env` 또는 Workers secret에만 둔다. `.env`는 gitignore다. `.env.example`의 키는 빈 칸이다.
- Gemini 호출은 `x-goog-api-key` 헤더를 쓴다. 키를 쿼리스트링에 붙이지 않는다.
- 오류 본문을 자를 때도 키를 로그에 찍지 않는다.
- `loadDotEnv()`는 이미 있는 환경 변수를 덮지 않는다.

## 고칠 때

계산 규칙을 바꾸면 차트 JSON이 바뀌고 캐시가 깨져야 한다. `CALC_VERSION`을 올린다. 프롬프트 문장만 바꾸면 `PROMPT_VERSION`을 올린다. `manseryeok`을 올리면 `ENGINE`과 골든 테스트를 함께 본다.
