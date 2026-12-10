# Next Role 작업 지침

- 변경 전 원격 저장소, 현재 브랜치, 작업 트리, 관련 이슈와 열린 PR을 확인한다. 다른 작업은 건드리지 않는다. 초기 문서 외 구현은 현재 main에서 범위별 브랜치를 만들고, 관련 이슈를 찾거나 하나만 등록한 뒤 구현 PR에 명시한다. 서로 관련 있는 변경을 검증 후 묶어서 커밋한다. 배포나 데이터 전환은 별도 요청 없이 하지 않는다.
- 한국어 UI·기획, TypeScript 식별자·프로토콜·커밋 제목은 영어를 기본으로 한다. pnpm, kebab-case 경로, camelCase 함수·변수, PascalCase 타입·컴포넌트를 사용한다. Rust 모듈·함수·필드는 Rust 관례의 snake_case로 하고 IPC JSON은 camelCase로 매핑한다. React 컴포넌트는 const 기반 선언을 우선하며 React.FC, any, 반복되는 어댑터를 추가하지 않는다.
- 기능마다 담당 계약 문서를 수정한다. 통계와 상태 규칙은 하나의 도메인 구현에서만 계산하고, UI에서 재추정하지 않는다. 실제 검증과 계획된 검증을 구분한다.
- Tauri 및 Rust/TS 경계는 [기술 설계](docs/architecture.md)에 따른다. 서버 상태와 통계의 원본은 Supabase Postgres에 두고 React에서 중복 계산하지 않는다. Tauri는 OS 기능만 지정 어댑터를 통해 호출한다. RLS·RPC·IPC 권한을 확대하기 전에 해당 변경의 필요성과 검증 경로를 기술 설계에 적는다.
- 실제 공고·면접 질문·제출 문서·DB 백업·Notion export·인증값은 Git, 이슈, 사진, 로그, CI에 넣지 않는다. UI 검증과 재현에는 합성 fixture만 사용한다.
- 외부 지침은 아래 고정 커밋의 소비자에게 적용할 부분만 읽는다. Next Role은 개인 레포다. Oddmash 계정 정책, develop 브랜치, 조직 CI, 배포 절차를 복제하거나 upstream을 수정하지 않는다. 개인 레포 결정은 이 파일과 제품 명세를 따른다. 단, Oddmash UI 공개 API 결함을 상위 저장소에서 고칠 때는 그 저장소 지침을 따른다.

| 변경 | 적용할 지침과 Next Role에서 남길 증거 |
| --- | --- |
| 제품·홈·통계 | [제품 기획](https://github.com/Oddmash/oddmash-skills/blob/3e8010d44905f843ee9ef299fb18fc483b022439/skills/oddmash-product-planning/SKILL.md), [대시보드](https://github.com/Oddmash/oddmash-skills/blob/3e8010d44905f843ee9ef299fb18fc483b022439/skills/oddmash-dashboard-design/SKILL.md). 첫 화면에서 완료할 행동, 데이터 없음과 0의 차이, 실제 렌더 증거를 남긴다. |
| 기능·데이터·복구 | [기술 설계](https://github.com/Oddmash/oddmash-skills/blob/3e8010d44905f843ee9ef299fb18fc483b022439/skills/oddmash-technical-architecture/SKILL.md), [보안·개인정보](https://github.com/Oddmash/oddmash-skills/blob/3e8010d44905f843ee9ef299fb18fc483b022439/skills/oddmash-security-privacy/SKILL.md). 실제 쓰기 경계, 복구 경로, 합성 차단 테스트를 남긴다. |
| 컴포넌트·텍스트 | [접근성](https://github.com/Oddmash/oddmash-skills/blob/3e8010d44905f843ee9ef299fb18fc483b022439/skills/oddmash-accessibility/SKILL.md). 기본 키보드 동작, 한국어 입력, 긴 라벨 표시를 검증한다. Oddmash UI의 공개 컴포넌트를 사용하고 Tailwind는 제품 배치를 담당한다. 공유 컴포넌트 자체의 결함과 앱에서만 필요한 변경을 섞지 않는다. |
| 인계·검증 | [개발 문서](https://github.com/Oddmash/oddmash-skills/blob/3e8010d44905f843ee9ef299fb18fc483b022439/skills/oddmash-developer-documentation/SKILL.md), [품질 검증](https://github.com/Oddmash/oddmash-skills/blob/3e8010d44905f843ee9ef299fb18fc483b022439/skills/oddmash-quality-assurance/SKILL.md). 정해진 리비전, 실제 실행한 명령, 브라우저 관찰과 남은 결함을 구분한다. |

## 구현 선택 기준

- 이미 쓰는 라이브러리와 플랫폼 API부터 확인한다. 로그인·세션은 Supabase Auth, 데이터 접근은 Supabase JS, 라우팅은 React Router, 서버 데이터 상태는 TanStack Query, 폼은 React Hook Form과 Zod, 공용 UI·배치는 Oddmash UI와 Tailwind를 쓴다. 직접 만든 라우터·인증·캐시·검증기나 같은 역할의 두 번째 라이브러리를 추가하지 않는다.
- 새 의존성은 실제 필요가 생겼을 때만 고른다. 현재 스택의 공개 API로 해결 가능한지, 라이선스·유지보수 상태, React/Vite와 WKWebView·WebView2 호환성, 번들 크기와 권한 비용을 확인한다. 결정은 PR에 한두 줄이면 충분하다. 직접 구현은 지원 상태·통계·제출본 불변성처럼 Next Role만의 규칙에 집중한다.
- 같은 기능의 계약을 여러 계층에서 독립적으로 만들지 않는다. Zod의 프런트 입력 검증은 UX에 쓰고, 데이터 무결성과 권한은 Postgres 제약·RLS·RPC에서 서버가 다시 검증한다. mutation의 중복·충돌·롤백은 실제 쿼리 테스트에서 확인한다.
- 검증은 변경한 경계에 맞춘다. 웹은 lint·typecheck·Vitest·빌드를 기본으로 하고 UI는 합성 데이터 Playwright, SQL은 PGlite와 로컬 Supabase API를 구분해 검증한다. PGlite는 인증 서비스가 아니라 PostgreSQL 규칙 검증이다. 실제 Google·OS별 앱 로그인과 운영 배포는 별도 환경에서 확인하기 전 완료로 표시하지 않는다.
