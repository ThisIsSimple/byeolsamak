# 별사막 오아시스 타로

990원(대추야자 1알) 웹 사주 서비스의 계산·API 기반이다. 화면 브랜드는 별사막, 마스코트는 별사막 여울이. 여담(yeodam.ai) 시리즈로 운영하고, 프로덕션 주소는 https://saju.yeodam.ai 이다. 화면, 로그인, 결제는 아직 없다. 기준 문서는 [AGENTS.md](AGENTS.md).

사주팔자는 [manseryeok](https://github.com/yhj1024/manseryeok) 2.0.0 (MIT, KASI 표)만 계산한다. 모델은 기둥을 만들지 않고, 계산 JSON을 읽어 한국어 풀이를 쓴다.

## 준비

Node.js 20 이상.

```bash
npm install
cp .env.example .env
```

`.env`의 `GEMINI_API_KEY`를 비워 두면 API와 eval은 mock 제공자를 쓴다. 네트워크 호출이 없다.

| 변수 | 의미 |
| --- | --- |
| `GEMINI_API_KEY` | Gemini 키. 비어 있으면 mock |
| `GEMINI_MODEL` | 기본 `gemini-3.8-flash`. `gemini-2.5-flash`는 새 키에서 404 |
| `LLM_PROVIDER` | `mock` 또는 `gemini`. 비우면 키가 있을 때만 gemini |
| `GEMINI_INPUT_USD_PER_MTOK` | 추정 단가, USD / 100만 입력 토큰. 기본 0.75 (2026-12-31까지 소개 단가) |
| `GEMINI_OUTPUT_USD_PER_MTOK` | 추정 단가, USD / 100만 출력 토큰. 기본 3.75 |
| `USD_KRW` | 추정 환율. 기본 1400 |
| `PORT` | Node 서버 포트. 기본 3000 |
| `CACHE_TTL_SECONDS` | 풀이 캐시 TTL. 기본 7일 |
| `APP_BASE_URL` | 공개 오리진. 로컬 예시는 `http://localhost:3000`, 프로덕션은 `https://saju.yeodam.ai`. API는 아직 이 값을 읽지 않는다 |

단가는 [Gemini 가격표](https://ai.google.dev/gemini-api/docs/pricing)를 보고 맞춘다. 이 저장소의 원화는 그 단가에 1400을 곱한 추정치다.

## API

```bash
npm run dev       # API http://localhost:3000
npm run dev:web   # 화면 http://localhost:5173  (/api 는 위의 API로 넘긴다)
npm start
npm run build     # dist/client 에 화면. wrangler 가 이 폴더를 정적 자산으로 올린다
```

```bash
curl -s http://localhost:3000/api/v1/health
curl -s http://localhost:3000/api/v1/themes

curl -s http://localhost:3000/api/v1/readings/new-year-2027 \
  -H 'content-type: application/json' \
  -d '{"person":{"nickname":"모래","gender":"female","calendar":"solar","date":"1995-03-15","time":"14:30","birthplace":{"name":"서울","longitude":126.978}},"preview":true}'
```

주제 id: `new-year-2027`, `christmas-love`, `natal`, `money-work-2027`, `love-2027`. 궁합은 `POST /api/v1/readings/compatibility`에 `personA`, `personB`.

화면과 API는 워커 하나에서 같은 출처로 나간다. 키가 없으면 mock이고, 응답의 `sample`이 true다. 배포 명령과 도메인은 [docs/deployment.md](docs/deployment.md).

## 테스트와 eval

```bash
npm test
npm run typecheck
LLM_PROVIDER=mock npm run eval
```

`npm run eval`은 `fixtures/personas.json`을 주제별로 돌리고 `reports/eval-latest.md`를 쓴다. 키가 없으면 mock으로 끝난다. 저장소에 들어 있는 리포트는 그 mock 실행이다. Gemini 실측이 아니다.

### Gemini로 실측할 때

키를 코드나 커밋에 넣지 않는다.

```bash
# .env에 GEMINI_API_KEY=... 를 넣은 뒤 (LLM_PROVIDER는 비운다)
npm run eval
```

한 줄로 돌리고 기본 Flash 모델을 지정하려면:

```bash
GEMINI_API_KEY="여기에_키" GEMINI_MODEL="gemini-3.8-flash" LLM_PROVIDER="gemini" npm run eval
```

주제를 줄이려면:

```bash
GEMINI_API_KEY="여기에_키" LLM_PROVIDER="gemini" npm run eval -- --limit 3 --themes new-year-2027,natal
```

`LLM_PROVIDER=gemini`인데 키가 없으면 스크립트는 종료한다. 없는 호출의 토큰이나 원화를 만들지 않는다.

## 더 읽을 곳

- [docs/product.md](docs/product.md) 주제, 가격, 대추야자, 여울이, 여담 시리즈
- [docs/deployment.md](docs/deployment.md) 프로덕션 주소, CORS, 토스 가맹
- [docs/manseryeok.md](docs/manseryeok.md) 계산 규칙과 경계
- [docs/reading-schema.md](docs/reading-schema.md) 풀이 JSON
- [docs/ROADMAP.md](docs/ROADMAP.md) 아직 만들지 않는 것
