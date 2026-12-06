# 정적 사이트 표준 배포 파이프라인 설계

## 1. 문제와 범위

- 대상: 개인 GitHub 저장소 여러 개. 주 배포처는 GitHub Pages와 Cloudflare(Workers 정적 자산, Pages).
- 현황(2026-12-06 조사)
  - Pages 배포 워크플로가 저장소마다 복사돼 있다. 구조는 비슷하지만 PR 검증 여부, 동시성 그룹, 빌드 명령이 제각각이다.
  - Cloudflare 저장소는 `wrangler.jsonc` + `assets.directory`를 쓰는 Workers 방식이고, 로컬에서 `npm run deploy`로 수동 배포한다.
  - 배포 후 확인(스모크 테스트)과 PR 미리보기는 어디에도 없다.
- 이번 범위: 중앙 저장소 하나에 재사용 워크플로와 자동 감지 액션을 두고, 각 저장소는 짧은 호출 파일만 둔다.
- 후속 범위: Docker·Spring Boot 배포, 모노레포 다중 사이트, Pages PR 미리보기(GitHub Pages는 PR별 미리보기를 지원하지 않음).

## 2. 구성

```
deploy-pipeline/
├─ .github/workflows/static-site.yml   재사용 워크플로 (workflow_call)
├─ .github/actions/detect/              패키지 매니저·빌드·테스트·산출물 폴더 자동 감지
│   ├─ action.yml
│   └─ detect.mjs
├─ templates/                           각 저장소에 복사할 호출 파일 3종
├─ scripts/install.mjs                  호출 파일을 대상 저장소에 설치
└─ tests/                               감지·설치 단위 테스트, 워크플로 구조 검사
```

호출 쪽 예시(전체가 이 정도):

```yaml
jobs:
  site:
    uses: seonyoungyoo16/deploy-pipeline/.github/workflows/static-site.yml@v1
    with:
      target: cloudflare-workers
    secrets: inherit
```

## 3. 흐름

| 이벤트 | github-pages | cloudflare-workers | cloudflare-pages |
|---|---|---|---|
| PR 열림·갱신 | 설치·테스트·빌드만 | 검증 후 `wrangler preview --name pr-N`, PR에 URL 댓글 | 검증 후 `pages deploy --branch pr-N`, PR에 URL 댓글 |
| PR 닫힘 | 없음 | `wrangler preview delete` | 없음(Cloudflare가 보관) |
| 기본 브랜치 푸시 | 검증 → `deploy-pages` → 스모크 | 검증 → `wrangler deploy` → 스모크 | 검증 → `pages deploy` → 스모크 |
| 수동 실행 | 기본 브랜치 푸시와 같음 | 같음 | 같음 |

- 모든 배포 잡은 `verify` 잡(설치 → 빌드 → 테스트 → 산출물 확인)이 통과해야 실행된다.
- 운영 배포 잡은 GitHub Environment(`github-pages` 또는 `production`)에 묶인다. 저장소 설정에서 이 환경에 승인자를 지정하면 운영 배포 직전에 사람이 승인하는 지점이 된다. 지정하지 않으면 머지가 곧 승인이다.

## 4. 자동 감지 규칙 (`detect.mjs`)

입력값이 주어지면 항상 입력값이 우선한다.

- 패키지 매니저: `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `package-lock.json` → npm(`npm ci`), lock 없이 `package.json`만 있으면 npm(`npm install`), 없으면 none.
- 빌드: `scripts.build`가 있으면 `<pm> run build`, 없으면 빌드하지 않는다.
- 테스트: `scripts.test`가 있고 npm 기본값(`no test specified`)이 아니면 `<pm> run test`. 입력 `none`이면 건너뛴다.
- 산출물 폴더(빌드 후 판정): wrangler 설정의 `assets.directory` → `dist`, `build`, `out`, `_site`, `docs`, `public` 중 `index.html`이 있는 첫 폴더(바로 아래 하위 폴더 하나에만 있으면 그 폴더, 예: `dist/client`) → 빌드를 하지 않은 저장소에 한해 루트 `index.html`이면 `.`. 빌드 후 루트 `index.html`은 Vite 등의 원본 템플릿이므로 쓰지 않는다. 찾지 못하면 실패한다.

## 5. 결정과 이유

| 결정 | 이유 | 검토한 대안 |
|---|---|---|
| 재사용 워크플로 + 태그(`@v1`) | 저장소마다 한 줄로 버전 고정, 고칠 때 중앙 한 곳 | 템플릿 복사(드리프트 발생), Starter workflow(org 전용) |
| 감지 로직을 Node 스크립트로 분리 | 로컬에서 단위 테스트 가능, 러너에 Node 기본 설치 | 워크플로 안 bash(테스트 어려움) |
| Workers 미리보기는 `wrangler preview` | Cloudflare가 `versions upload --preview-alias` 대신 권장(브랜치 격리, 정리 명령 제공) | 별칭 버전 URL |
| Cloudflare 배포 잡은 다시 설치·빌드 | `wrangler deploy`가 Worker 소스를 번들링하므로 `node_modules`가 필요 | 산출물만 전달(Worker 코드 누락) |
| 스모크 테스트는 curl 재시도 | 의존성 없이 배포 직후 전파 지연을 흡수 | Playwright(무겁고 사이트별 시나리오 필요) |

## 6. 시크릿과 권한

- Cloudflare: 저장소(또는 계정 전체) 시크릿 `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. 토큰 권한은 Workers Scripts 편집, Pages 편집 정도로 최소화한다.
- 호출 파일은 `secrets: inherit`를 쓴다. 중앙 저장소가 본인 소유이므로 허용하되, 다른 사람 저장소의 워크플로를 같은 방식으로 호출하지 않는다.
- 재사용 워크플로의 잡 권한은 호출 쪽 `permissions` 이하로만 줄어든다. 템플릿에 필요한 최소 권한을 미리 적어 둔다.

## 7. 롤백

- GitHub Pages: 이전 커밋에서 `workflow_dispatch`로 다시 실행하거나 되돌림 커밋을 머지한다.
- Cloudflare Workers: `npx wrangler rollback` 또는 대시보드의 Deployments에서 이전 버전 선택.
- Cloudflare Pages: 대시보드에서 이전 배포의 Rollback.

## 8. 인수 기준

| ID | 조건 | 기대 결과 | 확인 위치 |
|---|---|---|---|
| A1 | lockfile 종류별 저장소 | 올바른 pm과 설치 명령 감지 | `tests/detect.test.mjs` |
| A2 | build/test 스크립트 유무, npm 기본 test | 명령 감지 또는 건너뜀 | 단위 테스트 |
| A3 | wrangler `assets.directory`, 일반 폴더, 루트 index, 없음 | 산출물 폴더 감지, 없으면 오류 | 단위 테스트 |
| A4 | 입력 오버라이드 | 입력값 우선 | 단위 테스트 |
| A5 | 실제 저장소 사본 | 감지 → 설치 → 빌드 → 산출물 확인이 끝까지 통과 | 로컬 통합 실행 |
| A6 | `install.mjs` | 대상별 호출 파일 생성, 기존 파일은 `--force` 없이 보존 | `tests/install.test.mjs` |
| A7 | 워크플로 구조 | 잡 `needs`·입력 참조·시크릿 참조가 정의와 일치 | `tests/workflow.test.mjs` |
| A8 | GitHub에서 실제 실행 | PR 검증, 미리보기 URL 댓글, 운영 배포, 스모크 통과 | 중앙 저장소 공개 후 확인(미실행) |

## 9. 검증 결과 (2026-12-06, Windows 로컬, Node 24)

| ID | 결과 | 근거 |
|---|---|---|
| A1–A4, A6, A7 | 통과 | `npm test` 20/20 (스모크 스크립트 4건 포함) |
| A5 | 통과 2 / 차단 1 | 정적 문서 저장소 → `docs`, Vite + Worker 저장소 → `dist/client`(기존 수동 워크플로와 같은 폴더). Workers 저장소 1곳은 빌드가 저장소 밖 자료를 요구해 CI 빌드 불가(로컬 배포 유지) |
| A8 | 미실행 | 중앙 저장소 공개, Cloudflare 시크릿 필요 |
| 기타 | 미실행 | actionlint 정적 검사, pnpm 저장소 로컬 빌드(로컬에 pnpm 없음) |

검증 중 고친 것: 테스트를 빌드 뒤로 옮김(빌드 산출물을 검사하는 테스트가 있음), 빌드 후 루트 `index.html`(Vite 원본) 대신 `dist/client` 같은 한 단계 아래 산출물 감지.
