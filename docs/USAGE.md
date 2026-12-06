# 사용법

## 1. 처음 한 번: 중앙 저장소 공개

이 폴더를 GitHub `seonyoungyoo16/deploy-pipeline`으로 올리고 `v1` 태그를 단다. 다른 저장소의 워크플로가 재사용 워크플로를 호출하려면 중앙 저장소가 **공개** 저장소이거나, 비공개라면 Settings > Actions > General > Access에서 접근을 허용해야 한다.

```powershell
git tag v1; git push origin v1
```

중앙 저장소를 고친 뒤 기존 저장소에 반영하려면 `v1` 태그를 새 커밋으로 옮긴다(`git tag -f v1; git push -f origin v1`). 호환되지 않는 변경은 `v2`로 낸다.

## 2. 저장소에 붙이기

```powershell
node C:\workspace\deploy-pipeline\scripts\install.mjs C:\workspace\<저장소> --dry-run
```

- 대상은 자동 제안된다. `wrangler.*` 설정이 있으면 `cloudflare-workers`, 없으면 `github-pages`.
- 직접 정하려면 `--target github-pages|cloudflare-workers|cloudflare-pages`.
- 입력값은 `--with 키=값`으로 넘긴다. 확인 후 `--dry-run`을 빼고 실행하면 `.github/workflows/site.yml`이 생긴다.
- 기존 배포 워크플로(`pages.yml` 등)가 있으면 경고한다. 옮길 때는 기존 파일을 지워야 중복 배포가 생기지 않는다.

배포처별 준비:

| 대상 | 준비 |
|---|---|
| github-pages | Settings > Pages > Source를 **GitHub Actions**로 |
| cloudflare-workers | 시크릿 `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. 미리보기를 쓰려면 `wrangler.jsonc`에 `"preview_urls": true` |
| cloudflare-pages | 위 시크릿 + Cloudflare에 Pages 프로젝트 생성, `--with cloudflare-project-name=<이름>` |

시크릿은 저장소마다 넣는 대신 `gh secret set CLOUDFLARE_API_TOKEN --repo <owner>/<repo>`로 스크립트화할 수 있다.

## 3. 입력값

| 입력 | 기본값 | 설명 |
|---|---|---|
| `target` | (필수) | `github-pages`, `cloudflare-workers`, `cloudflare-pages` |
| `working-directory` | `.` | 사이트가 하위 폴더에 있을 때 |
| `node-version` | `22` | |
| `build-command` | 자동 | `scripts.build`가 있으면 실행. `none`이면 빌드 안 함 |
| `test-command` | 자동 | `scripts.test`가 있으면 빌드 **후** 실행. `none`이면 건너뜀 |
| `output-dir` | 자동 | wrangler `assets.directory` → `dist`·`build`·`out`·`_site`·`docs`·`public`(한 단계 아래 포함) |
| `preview` | `true` | Cloudflare PR 미리보기 |
| `cloudflare-project-name` | | cloudflare-pages 필수 |
| `wrangler-environment` | | `--env` 이름 |
| `wrangler-version` | `4` | |
| `wrangler-args` | | 운영 배포 명령 뒤에 붙일 인자. 예: `--keep-vars` |
| `smoke-path` | `/` | 배포 후 확인할 경로. 빈 값이면 생략 |
| `smoke-status` | `200` | 로그인 벽이 있는 사이트는 `401` 등 |
| `smoke-text` | | 응답 본문에 있어야 할 문구 |

GitHub Pages 빌드에는 환경 변수 `PAGES_BASE_PATH`(예: `/repo/`)와 `PAGES_BASE_URL`이 들어간다. 저장소 이름 경로로 서비스되는 사이트는 빌드 설정에서 이 값을 base로 쓴다.

## 4. 운영 배포 승인

- Settings > Environments에서 `github-pages` 또는 `production` 환경에 Required reviewers를 지정하면 운영 배포 직전에 승인을 기다린다.
- 무료 플랜에서 Required reviewers는 공개 저장소에만 적용된다. 비공개 저장소는 머지가 곧 배포 승인이다.

## 5. 롤백

- GitHub Pages: 되돌림 커밋을 머지하거나 이전 커밋에서 Actions > Site > Run workflow.
- Cloudflare Workers: `npx wrangler rollback` 또는 대시보드 Deployments.
- Cloudflare Pages: 대시보드 Deployments에서 이전 배포 Rollback.

## 6. 개발

```powershell
npm install; npm test
```

```powershell
bash scripts/simulate-build.sh <저장소 사본 경로>
```

`simulate-build.sh`는 빌드 액션과 같은 순서(감지 → 설치 → 빌드 → 테스트 → 산출물 확인)를 로컬에서 실행한다. 원본 폴더 대신 `git clone`한 사본에서 실행한다.
