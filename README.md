# 별사막 오아시스 타로

990원(대추야자 1알) 웹 사주 서비스다. 화면 브랜드는 별사막, 마스코트는 별사막 여울이. 여담(yeodam.ai) 시리즈로 운영한다. 화면은 https://byeolsamak.com, Reading API는 https://api.byeolsamak.com 로 따로 배포해 다른 서비스에도 제공한다. 로그인과 결제는 아직 없다(화면에 UI 상태만 있다). 기준 문서는 [AGENTS.md](AGENTS.md).

## 구조

npm workspaces 모노레포다.

```
apps/api/               Hono Reading API. Worker byeolsamak-api → api.byeolsamak.com
apps/web/               화면(Vite). 정적 자산 전용 Worker byeolsamak → byeolsamak.com
packages/saju-engine/   @byeolsamak/saju-engine  생년월일시 → 사주 JSON (manseryeok, 순수 함수)
packages/contracts/     @byeolsamak/contracts    API 요청·응답 zod 스키마와 타입
fixtures/               페르소나와 골든 기둥
```

패키지는 TS 소스를 그대로 export한다. 빌드 단계가 없다. Reading API에는 결제·원장 로직을 넣지 않는다.

사주팔자는 [manseryeok](https://github.com/yhj1024/manseryeok) 2.0.0 (MIT, KASI 표)만 계산한다. 모델은 기둥을 만들지 않고, 계산 JSON을 읽어 한국어 풀이를 쓴다.

## 준비

Node.js 20 이상.

```bash
npm install
cp .env.example .env
```

API는 `apps/api/.env`와 저장소 루트의 `.env`를 읽는다. `.env`의 `GEMINI_API_KEY`를 비워 두면 API와 eval은 mock 제공자를 쓴다. 네트워크 호출이 없다.

| 변수 | 의미 |
| --- | --- |
| `GEMINI_API_KEY` | Gemini 키. 비어 있으면 mock |
| `GEMINI_MODEL` | 공통 기본 모델. 생략하면 `gemini-4-hydrogen`이고, 테마의 `ai.model`이 우선한다 |
| `LLM_PROVIDER` | `mock` 또는 `gemini`. 비우면 키가 있을 때만 gemini |
| `GEMINI_INPUT_USD_PER_MTOK` | 추정 단가, USD / 100만 입력 토큰. 기본 1.50 (`gemini-4-hydrogen` 유료 단가) |
| `GEMINI_OUTPUT_USD_PER_MTOK` | 추정 단가, USD / 100만 출력 토큰. 기본 7.50 |
| `USD_KRW` | 추정 환율. 기본 1400 |
| `PORT` | Node 서버 포트. 기본 3000 |
| `CACHE_TTL_SECONDS` | 풀이 캐시 TTL. 기본 7일 |
| `APP_BASE_URL` | 화면의 공개 오리진. 로컬 예시는 `http://localhost:5173`, 프로덕션은 `https://byeolsamak.com`. API는 아직 이 값을 읽지 않는다 |
| `CORS_ALLOW_ORIGINS` | 브라우저에서 API를 부를 수 있는 출처, 쉼표 구분. 기본 `https://byeolsamak.com,http://localhost:5173,http://127.0.0.1:5173`. `*`는 받지 않는다 |
| `VITE_API_BASE_URL` | 화면이 빌드할 때 박는 API 오리진. `apps/web/.env.production`에 `https://api.byeolsamak.com`. 비우면 같은 출처 |

단가는 [Gemini 가격표](https://ai.google.dev/gemini-api/docs/pricing)를 보고 맞춘다. 이 저장소의 원화는 그 단가에 1400을 곱한 추정치다.

테마별 모델과 미리보기·본편의 섹션은 서버 등록부 `READING_SETTINGS`에서 정한다. [모델과 섹션 설정 예시](docs/reading-schema.md#테마별-모델과-섹션-설정)

## 실행

```bash
npm run dev       # API http://localhost:3000 + 화면 http://localhost:5173 (/v1 은 API로 넘긴다)
npm run dev:api   # API만
npm run dev:web   # 화면만
npm start         # API, watch 없이
npm run build     # apps/web/dist 에 화면, apps/api/dist 에 워커 번들(올리지 않음)
```

## API

```bash
curl -s http://localhost:3000/v1/health
curl -s http://localhost:3000/v1/themes

curl -s http://localhost:3000/v1/readings/new-year-2027 \
  -H 'content-type: application/json' \
  -d '{"person":{"nickname":"모래","gender":"female","calendar":"solar","date":"1995-03-15","time":"14:30","birthplace":{"name":"서울","longitude":126.978}},"preview":true}'
```

주제 id: `new-year-2027`, `christmas-love`, `santa-gift`, `natal`, `money-work-2027`, `love-2027`. 궁합은 `POST /v1/readings/compatibility`에 `personA`, `personB`. 프로덕션은 `https://api.byeolsamak.com/v1/...`. 예전 경로 `/api/v1/...`도 전환 기간 동안 같이 받는다. 웹 전환 후 제거 예정이다.

화면과 API는 Worker가 따로다. 화면은 `VITE_API_BASE_URL`로 API를 부르고, API는 `CORS_ALLOW_ORIGINS`의 출처에만 CORS 헤더를 붙인다. 키가 없으면 mock이고, 응답의 `sample`이 true다. 배포 명령과 도메인은 [docs/deployment.md](docs/deployment.md).

## 테스트와 eval

```bash
npm test
npm run typecheck
LLM_PROVIDER=mock npm run eval
```

`npm run eval`은 `fixtures/personas.json`을 주제별로 돌리고 `apps/api/reports/eval-latest.md`를 쓴다. 키가 없으면 mock으로 끝난다. 저장소에 들어 있는 리포트는 그 mock 실행이다. Gemini 실측이 아니다.

### Gemini로 실측할 때

키를 코드나 커밋에 넣지 않는다.

```bash
# .env에 GEMINI_API_KEY=... 를 넣은 뒤 (LLM_PROVIDER는 비운다)
npm run eval
```

한 줄로 돌리고 모델을 지정하려면(기본값과 같다):

```bash
GEMINI_API_KEY="여기에_키" GEMINI_MODEL="gemini-4-hydrogen" LLM_PROVIDER="gemini" npm run eval
```

주제를 줄이려면:

```bash
GEMINI_API_KEY="여기에_키" LLM_PROVIDER="gemini" npm run eval -- --limit 3 --themes new-year-2027,natal
# 페르소나를 골라서: --personas P01,G01
```

`LLM_PROVIDER=gemini`인데 키가 없으면 스크립트는 종료한다. 없는 호출의 토큰이나 원화를 만들지 않는다.

## 더 읽을 곳

- [docs/product.md](docs/product.md) 주제, 가격, 대추야자, 여울이, 여담 시리즈
- [docs/deployment.md](docs/deployment.md) 두 Worker, 도메인, CORS, 전환 순서, 토스 가맹
- [docs/manseryeok.md](docs/manseryeok.md) 계산 규칙과 경계
- [docs/reading-schema.md](docs/reading-schema.md) 풀이 JSON
- [docs/ROADMAP.md](docs/ROADMAP.md) 아직 만들지 않는 것
