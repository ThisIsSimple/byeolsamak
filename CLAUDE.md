# Claude Code

프로젝트의 기준은 [AGENTS.md](AGENTS.md)다. 그 문서가 이 파일과 다르면 AGENTS.md를 따른다.

@AGENTS.md

## 이 도구에서

- 저장소 루트에서 작업한다. npm workspaces 모노레포다: `apps/api`(Reading API), `apps/web`(화면), `packages/saju-engine`(계산), `packages/contracts`(API 계약).
- 화면은 `apps/web`이다. 디자인 규칙은 `byeolsamak-design` 스킬을 따른다.
- 결제, 로그인, 대추야자 원장, 추천, 토스 미니앱은 [docs/ROADMAP.md](docs/ROADMAP.md)에만 적혀 있다. 지금 구현하지 않는다. `apps/api`에는 결제·원장 로직을 넣지 않는다.
- 프로덕션 주소는 화면 https://byeolsamak.com, API https://api.byeolsamak.com 이다. 화면 앞쪽은 별사막·여울이, 푸터는 사업자 정보와 여담 시리즈. 결제는 여담의 기존 토스 가맹으로 붙인다. [docs/deployment.md](docs/deployment.md).
- 사주 기둥은 `calculateChart()`만 만든다. 프롬프트에 계산을 맡기지 않는다.
- `GEMINI_API_KEY`는 `.env`에만 둔다. 값을 출력하거나 커밋하지 않는다.
- 마치기 전에 `npm test`와 `LLM_PROVIDER=mock npm run eval`을 실행한다. 화면을 고쳤으면 `npm run typecheck`, `npm run build`도.
- 계산을 바꾸면 `packages/saju-engine/src/version.ts`의 `CALC_VERSION`, 프롬프트를 바꾸면 `apps/api/src/version.ts`의 `PROMPT_VERSION`을 올린다. 파일 이동만으로는 올리지 않는다.
- 궁합만의 프롬프트(`[두 사람 사이]`, 궁합 지시문, `checkPairClaims`)를 바꾸면 `PROMPT_VERSION` 대신 `COMPATIBILITY_PROMPT_VERSION`(`apps/api/src/version.ts`)을 올린다. `pair.ts`의 관계 규칙을 바꾸면 `CALC_VERSION`이다. [docs/compatibility-pair.md](docs/compatibility-pair.md).
