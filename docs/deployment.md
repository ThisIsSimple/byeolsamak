# 배포

화면과 API는 Cloudflare Worker 하나다. 프로덕션 주소는 https://saju.yeodam.ai. 화면 앞쪽은 별사막과 여울이. 푸터에 yeodam.ai와 같은 사업자 정보와 ‘여담 시리즈’를 적는다.

byeolsamak.com은 프로덕션 주소가 아니다. 나중에 연결하면 https://saju.yeodam.ai 로만 보낸다.

## 왜 Worker 하나인가

2026-11-30에 확인한 Cloudflare 문서 기준이다.

- [Pages 시작 문서](https://developers.cloudflare.com/pages/get-started/)는 새 정적 사이트와 풀스택 앱을 Workers에서 시작하라고 적는다. Pages는 이미 있는 프로젝트를 위해 남아 있다.
- [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)는 HTML·CSS·이미지를 Worker 버전에 같이 올리고, 맞는 파일은 Worker 코드를 실행하지 않고 서빙한다. `/api/*`만 `run_worker_first`로 코드를 먼저 탄다.
- [Pages에서 Workers로](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)는 정적 요청 요금이 Pages와 같고, Durable Objects·Cron·로그·점진 배포·롤백은 Workers가 더 넓다고 비교한다.

Pages에 화면을 두고 API Worker를 따로 두면 배포가 두 번이고, 롤백도 따로다. 출처가 갈라지면 CORS가 필요하다. 한 Worker에 자산과 `/api/v1`을 두면 같은 버전이고 같은 출처라 프로덕션 CORS가 필요 없다.

커스텀 도메인의 조건은 이렇다. Workers 커스텀 도메인은 그 존의 네임서버가 Cloudflare에 있어야 한다. Pages는 Cloudflare DNS가 아닌 도메인도 붙일 수 있다. yeodam.ai가 Cloudflare 존이 아니면 `saju.yeodam.ai` 연결 전에 네임서버를 옮겨야 한다. 이 서비스는 그 조건을 전제로 한다.

설정은 `wrangler.jsonc`다. [Wrangler 설정](https://developers.cloudflare.com/workers/wrangler/configuration/)은 새 프로젝트에 JSONC를 권한다.

| 항목 | 값 |
| --- | --- |
| Worker 이름 | `byeolsamak` |
| 엔트리 | `src/index.ts` |
| 화면 빌드 | `dist/client` (`assets.directory`) |
| 자산 바인딩 | `ASSETS` |
| API | `/api/v1/...`. `run_worker_first`는 `/api/*` |
| 커스텀 도메인 | `routes = [{ pattern: "saju.yeodam.ai", custom_domain: true }]` |
| `APP_BASE_URL` | `https://saju.yeodam.ai` (var) |
| `GEMINI_API_KEY` | secret. 설정 파일에 없다. 없으면 mock이고 응답 `sample`이 true |
| compatibility date | `2026-11-30` |

`/api`가 아닌 경로는 정적 파일이다. `index.html`, `read.html`, `compatibility.html`.

## 로컬

```bash
npm install
npm test
npm run dev       # API http://localhost:3000
npm run dev:web   # 화면 http://localhost:5173, /api 는 3000으로 프록시
```

## 빌드와 배포

`npm run build`는 Vite로 `dist/client`를 만든다. Wrangler가 `src/index.ts`를 묶고 그 폴더를 자산으로 올린다.

로그인 없이 묶기만 할 때 (업로드하지 않음):

```bash
npm run build
npx wrangler deploy --dry-run --outdir dist-worker
```

`npm run deploy:dry`는 위 두 줄을 이어서 실행한다. `dist-worker`에 워커 번들이 생긴다. 화면 파일은 `dist/client`에 남는다.

실제로 올릴 때:

```bash
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

키를 아직 안 넣으면 배포된 워커는 mock으로 동작하고, 화면은 예시 풀이라고 표시한다. `wrangler secret put`은 그 자체로 새 버전을 배포한다.

GitHub Actions는 `.github/workflows/deploy.yml`이고 `workflow_dispatch`로만 돈다. 푸시로는 배포하지 않는다. 저장소 시크릿 `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`가 필요하다. Gemini 키는 GitHub 시크릿이 아니라 워커 시크릿이다. 배포 명령은 이미 있는 시크릿을 지우지 않는다.

## 프리뷰

프로덕션 설정은 커스텀 도메인이 있어 `workers.dev`가 기본으로 꺼진다. 시험 환경은 둘 중 하나로 둔다.

- `workers.dev`: 별도 env에서 `workers_dev: true`로 `byeolsamak.<계정>.workers.dev`.
- `saju-dev.yeodam.ai`: 같은 존의 커스텀 도메인. `APP_BASE_URL`도 그 주소로 바꾼다.

프리뷰 URL은 접근 제한을 걸기 전에는 공개다. 프로덕션 커스텀 도메인과 프리뷰를 한 명령에 섞지 않는다.

## 롤백

워커 버전에는 스크립트와 그 버전의 자산 매니페스트가 같이 있다. `npx wrangler deployments list`로 버전을 보고 `npx wrangler rollback`으로 이전 버전으로 되돌린다. 화면과 API가 한 버전이라 둘 중 하나만 남는 상태가 되지 않는다.

배포가 퍼지는 동안 HTML과 해시된 자산이 잠시 다른 버전을 볼 수 있다. [Version skew and static assets](https://developers.cloudflare.com/workers/static-assets/routing/version-skew/)를 본다.

롤백은 KV 데이터나 워커 밖의 자원까지 되돌리지 않는다. [롤백 한계](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).

## 결제 가맹

결제는 yeodam.ai의 기존 토스페이먼츠 가맹 계약을 쓴다. 가맹을 새로 신청하지 않는다. saju.yeodam.ai는 같은 도메인 가족이라 사이트 심사를 따로 받지 않는다. 토스에는 상품 범위에 별사막을 넣는 변경만 확인한다. 성공·실패 URL은 `APP_BASE_URL`만 쓴다.
