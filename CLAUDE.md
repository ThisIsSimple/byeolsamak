# Claude Code

프로젝트의 기준은 [AGENTS.md](AGENTS.md)다. 그 문서가 이 파일과 다르면 AGENTS.md를 따른다.

@AGENTS.md

## 이 도구에서

- 저장소 루트에서 작업한다.
- 결제, 로그인, 프론트, 대추야자 원장, 추천, 토스 미니앱은 [docs/ROADMAP.md](docs/ROADMAP.md)에만 적혀 있다. 지금 구현하지 않는다.
- 프로덕션 주소는 https://saju.yeodam.ai 이다. 화면 앞쪽은 별사막·여울이, 푸터는 사업자 정보와 여담 시리즈. 결제는 여담의 기존 토스 가맹으로 붙인다. [docs/deployment.md](docs/deployment.md).
- 사주 기둥은 `calculateChart()`만 만든다. 프롬프트에 계산을 맡기지 않는다.
- `GEMINI_API_KEY`는 `.env`에만 둔다. 값을 출력하거나 커밋하지 않는다.
- 마치기 전에 `npm test`와 `LLM_PROVIDER=mock npm run eval`을 실행한다.
- 계산이나 프롬프트를 바꾸면 `src/version.ts`의 해당 버전을 올린다.
