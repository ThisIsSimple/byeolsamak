이어서 두 가지를 해 줘. 저장소 주인(전윤민)이 직접 지시한 작업이야. 비대화형(-p)이니 질문하지 말고, 애매하면 아래 원칙에 맞게 정하고 마지막 보고에 적어. 브랜치는 그대로 `design/cute-night-desert`. 단계마다 커밋. **push·배포(wrangler deploy)·비밀값(.env*) 금지.**

주인 원문:
> "서버는 따로 배포가 되는게 좋을 것 같은데, 그래야 다른 서비스들에 제공을 할 수 있으니깐. api.saju.yeodam.ai 이렇게 해서 하나 배포하면 좋을 것 같아. hono로 된 서버와 프론트를 모노레포 구조로 작업해줘. 그리고 ... 피클 AI의 UI인데, 중앙 상단에 나의 개인 비서 캐릭터가 있고, 나의 터치나 액션에 의해서 움직이는 애니메이션이 있어. 이런 형태로 중앙 상단에 우리 여울이를 귀엽게 해서 넣으면 좋을 것 같아!"

먼저 읽기: AGENTS.md, CLAUDE.md, README.md, docs/deployment.md, docs/ROADMAP.md, wrangler.jsonc, .github/workflows/deploy.yml, package.json, src/index.ts, src/api/app.ts, vite.config.ts, docs/design/DESIGN_BRIEF.md(특히 12장 새로 추가), .claude/skills/byeolsamak-design/SKILL.md(마지막 "상단 중앙 여울이"), docs/design/refs/pickle-mascot-topcenter.png(있으면).

## A. 모노레포 (먼저)

목표 구조(npm workspaces. pnpm으로 바꾸지 않는다):
```
apps/api/        Hono 서버. Worker 이름 byeolsamak-api, 커스텀 도메인 api.saju.yeodam.ai
  src/ (지금 src/api, src/cache, src/llm, src/reading, src/eval, env.ts, version.ts, node.ts, index.ts)
  wrangler.jsonc, test/, package.json
apps/web/        프론트(Vite). Worker 이름 byeolsamak(지금 이름 유지 → saju.yeodam.ai 도메인이 그대로 붙어 있음), 정적 자산 전용
  index.html, read.html, compatibility.html, src/, public/, vite.config.ts, wrangler.jsonc, package.json
packages/saju-engine/   지금 src/calc (manseryeok 의존, 순수 함수) + 그 테스트
packages/contracts/     API 요청/응답 zod 스키마와 TS 타입(입력 PersonInput, 읽기 응답 등). api와 web이 같이 import
fixtures/               그대로 루트(테스트가 경로로 참조하면 맞게 고침)
```
- 원칙: **Reading API에는 결제·원장 로직이 없다**(기술 제안서 원칙). 결제가 붙을 자리는 나중에 apps/web 쪽 BFF나 별도 앱이지 apps/api가 아니다. 문서에 그렇게 적는다.
- API 경로: `api.saju.yeodam.ai/v1/...`. 지금 `/api/v1/...`은 전환용 별칭으로 같이 받는다(문서에 "웹 전환 후 제거 예정").
- CORS: Hono `cors()` 미들웨어, 허용 출처는 env `CORS_ALLOW_ORIGINS`(쉼표 구분). 기본값 `https://saju.yeodam.ai,http://localhost:5173,http://127.0.0.1:5173`. 그 밖의 출처는 CORS 헤더 없음. 테스트 추가(허용/거부 각각).
- 웹: `VITE_API_BASE_URL`(빌드 시). 비어 있으면 같은 출처(개발에서는 Vite proxy `/v1`·`/api` → `http://localhost:3000`). 프로덕션 빌드 기본값은 `apps/web/.env.production`에 `VITE_API_BASE_URL=https://api.saju.yeodam.ai`(비밀 아님, 커밋 가능). 지금 web 코드의 fetch 경로를 전부 이 base로.
- apps/web/wrangler.jsonc: `main` 없이 assets 전용(`assets.directory: ./dist`, SPA 아님 → `not_found_handling` 기본), routes `saju.yeodam.ai` custom_domain. vars에 API 관련 것은 두지 않음.
- apps/api/wrangler.jsonc: 지금 wrangler.jsonc의 vars·observability 유지, assets 제거, routes `api.saju.yeodam.ai` custom_domain, `CORS_ALLOW_ORIGINS` var. GEMINI_API_KEY는 secret 주석만.
- 루트 package.json: workspaces, 스크립트 `dev`(api+web 동시: `npm run dev -w apps/api & npm run dev -w apps/web` 같은 간단한 방식이나 `concurrently` devDependency 허용), `test`(전 워크스페이스), `typecheck`, `build`, `eval`, `deploy:api:dry`, `deploy:web:dry`. 기존 명령 이름이 문서에 있으면 같이 고친다.
- TS: 루트 `tsconfig.base.json` + 각 패키지 tsconfig. 패키지 import는 `@byeolsamak/saju-engine`, `@byeolsamak/contracts`(소스 TS를 직접 export, 빌드 단계 없음 — Vite/wrangler/tsx가 TS를 바로 읽게).
- `src/version.ts`의 CALC_VERSION 등은 내용이 안 바뀌면 올리지 않는다(캐시 키 유지). 파일 이동만으로는 올리지 않음.
- GitHub Action: `deploy.yml`을 수동 실행 + 입력 `target: api | web | both`. 각 job이 `npm ci` → `npm test` → 해당 워크스페이스 build → `npx wrangler deploy` (working-directory 각 앱). 실제로 실행하지는 마.
- 문서: AGENTS.md, CLAUDE.md(경로·명령·아키텍처 표 갱신, "프론트 만들지 않는다" 문구는 지금 상태에 맞게 "web은 apps/web, 디자인 규칙은 byeolsamak-design 스킬"로), README.md, docs/deployment.md(두 Worker, 도메인, CORS, 전환 순서), `.claude/skills/byeolsamak-design/SKILL.md`의 경로(`web/` → `apps/web/`)와 스크린샷 명령.
- 스크린샷 스크립트 `.claude/skills/byeolsamak-design/scripts/screenshot.mjs`가 새 구조의 dev 서버에서 그대로 돌아야 한다(API 경로가 바뀌면 고친다).
- 검증: `npm ci`(lock 갱신은 `npm install`), `npm test`, `npm run typecheck`, `npm run build`, `LLM_PROVIDER=mock npm run eval`, 두 앱 `wrangler deploy --dry-run --outdir <tmp>`(배포 아님, dry-run만 허용), dev 서버 띄워 스크린샷으로 흐름(flow-3-preview) 확인. → 커밋 "chore: split into apps/api, apps/web, packages/* monorepo" (필요하면 여러 커밋)

## B. 상단 중앙 여울이 (그다음)

브리프 12장, 스킬 "상단 중앙 여울이" 그대로:
- 모든 페이지 헤더 중앙에 둥글고 귀여운 여울이(인라인 SVG, 그룹 `#ears #eyes #tail #body #props`), 헤더 아래 경계에 반쯤 걸침, 스크롤 시 88→56px.
- `apps/web/src/yeoul.ts` 상태 머신: `idle | poke | listen | nod | thinking | happy | sad | date`, `data-mood`, 이벤트 `yeoul:mood`. idle 무작위 깜빡임·숨쉬기·꼬리. 탭→poke+말풍선, 입력 포커스→listen, 생년월일 8자리→nod, 제출→thinking, 결과→happy, 오류→sad, 결제 시트→date.
- 버튼 역할, `aria-live` 말풍선, `prefers-reduced-motion`에서 루프 끔. 외부 라이브러리 금지.
- 기존 히어로 여울이와 같은 얼굴. 이미 만든 포즈 SVG와 어울리게 필요하면 다듬는다.
- 스크린샷: 각 단계 390/1280 + Playwright로 여울이 탭 후 `m390-yeoul-poke.png`, 제출 직후 thinking, 결과 후 happy 각 1장(스크립트에 추가해도 됨). 이미지를 직접 열어 확인. → 커밋 "design(web): top-center 여울이 with idle and reactive moods"

## 마지막 보고 (표준 출력)
- 새 디렉터리 트리(2단계 깊이), 워크스페이스 목록, 주요 명령
- `git log --oneline cursor/saju-foundation-0219..HEAD`
- test/typecheck/build/eval/dry-run 결과
- 배포 전환에 필요한 단계(주인이 할 일): byeolsamak-api 첫 배포, GEMINI_API_KEY secret을 byeolsamak-api에, api.saju.yeodam.ai 커스텀 도메인, 웹 재배포(VITE_API_BASE_URL), 확인 후 `/api/v1` 별칭 제거 시점, KV 바인딩 이동 여부
- 건너뛴 것, 알려진 문제
