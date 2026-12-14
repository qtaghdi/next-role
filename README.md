# Next Role

Next Role은 지원할 공고부터 면접과 제출본까지 한곳에서 관리하는 개인용 구직 기록 앱입니다. 어디에 지원했고, 다음에 무엇을 준비해야 하는지 바로 확인할 수 있습니다.

[웹 앱](https://next-role-pi.vercel.app/) · [제품 문서](docs/product-spec.md) · [이슈](https://github.com/qtaghdi/next-role/issues)

<img alt="Next Role 로고" src="apps/web/public/brand/next-role-icon.svg" width="112">

## 할 수 있는 일

- **공고와 지원 현황** — 공고, 마감일, 지원일, 전형을 기록하고 회사·직군·한글 초성으로 찾아봅니다.
- **일정과 체크리스트** — 마감과 면접 일정을 보고, 준비 항목을 정리합니다. Google 캘린더를 연결할 수도 있습니다.
- **제출 자료** — PDF, Figma 및 외부 링크의 버전을 관리하고, 공고마다 실제로 제출한 버전을 연결합니다.
- **기록과 통계** — 면접 질문, 전형 결과, 회사 리뷰 링크를 남기고 지원 기간별 통계를 확인합니다.

## 로컬에서 시작하기

[.node-version](.node-version)의 Node.js 버전과 [package.json](package.json)의 pnpm 버전을 사용합니다. 데모는 Supabase나 로그인 없이 합성 데이터로 실행됩니다.

```sh
pnpm install --frozen-lockfile
pnpm dev:demo
```

실제 지원 기록은 데모나 저장소에 넣지 않습니다. 로컬 Supabase로 인증·저장 흐름을 확인하려면 [운영 문서](docs/deployment-operations.md)와 [환경변수 예시](apps/web/.env.example)를 참고하세요. 데스크톱 개발에는 OS별 Tauri 도구 체인이 필요합니다.

## 기술 구성

웹은 React, Vite, [Oddmash UI](https://github.com/Oddmash/oddmash-ui)를 사용합니다. macOS와 Windows용 Tauri 앱은 같은 웹 화면을 사용하며, 인증·데이터·파일은 Supabase가 담당합니다. 운영 웹 앱은 Vercel에서 호스팅되며, 운영 기록에 접근하려면 별도 권한이 필요합니다.

[기술 설계](docs/architecture.md) · [데이터 모델](docs/data-model.md) · [Google 캘린더](docs/google-calendar.md) · [Notion 이관](docs/notion-migration.md) · [개발 지침](AGENTS.md)
