# deploy-pipeline

정적 사이트를 GitHub Pages와 Cloudflare(Workers·Pages)에 배포하는 공용 GitHub Actions 파이프라인.

- PR: 설치 → 빌드 → 테스트, Cloudflare는 PR별 미리보기 URL을 댓글로 남김
- 기본 브랜치: 검증 → 배포 → 스모크 테스트
- 각 저장소에는 15줄 남짓한 호출 파일만 둔다

```yaml
jobs:
  site:
    uses: seonyoungyoo16/deploy-pipeline/.github/workflows/static-site.yml@v1
    with:
      target: github-pages
```

- 사용법: [docs/USAGE.md](docs/USAGE.md)
- 설계와 결정: [docs/DESIGN.md](docs/DESIGN.md)
