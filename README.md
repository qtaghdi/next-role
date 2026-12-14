# Next Role

공고, 지원 현황, 면접 기록과 제출 자료를 관리하는 개인용 취업 앱. Mac·Windows에서는 Tauri 앱을 기본으로 사용하고, 스마트폰과 브라우저에서는 같은 화면을 Vercel 웹앱으로 연다. React·Oddmash UI·Tailwind 화면과 Supabase의 공용 DB·인증·파일을 함께 사용한다. Notion은 한 번만 이관한다.

공고, 주간 일정, 전형·면접 기록, 제출 자료, 통계와 암호화 백업을 로컬 Supabase로 사용할 수 있다. Mac·Windows Tauri 셸은 같은 웹 화면을 번들한다. Vercel 운영 배포, 호스팅 Supabase 프로젝트 생성, 실제 Notion 이관은 아직 하지 않았다.

| 문서 | 여기서 결정하는 것 |
| --- | --- |
| [제품 명세](docs/product-spec.md) | 홈의 주간 일정, 공고 목록, 상세 체크리스트, 문서, 통계 UX |
| [데이터 모델](docs/data-model.md) | 날짜·상태·전형·제출본의 불변 조건과 지표 집계 |
| [기술 설계](docs/architecture.md) | 공유 웹 번들, Tauri 셸, Supabase Auth·DB·파일·권한 |
| [Google 캘린더](docs/google-calendar.md) | 전용 캘린더, 별도 Google 계정과 알림 설정 |
| [배포와 운영](docs/deployment-operations.md) | Vercel Hobby, Supabase Free 일시정지, 백업과 복구 |
| [Notion 이관](docs/notion-migration.md) | 원본 필드 매핑, 누락 조사, 재실행, 전환 및 복구 |
| [구현 계획](docs/implementation-plan.md) | 첫 작업의 완료 조건, 전체 구현 순서, 검증과 출시 조건 |
| [AGENTS.md](AGENTS.md) | 개인 레포 작업 규칙과 개발 지침 |

처음 개발할 때는 [첫 번째 작업](docs/implementation-plan.md#nr-01-공고를-등록하고-다시-찾기)을 실행한다. 실제 공고나 이력서는 Git에 넣지 않는다.

## 로컬 개발

Node 24.14.0과 pnpm 12.14.0으로 `pnpm install --frozen-lockfile`을 실행한다. `pnpm dev:demo`는 합성 전용이며 세션에만 저장한다. 실제 지원 기록을 입력하지 않는다. 정상 앱 빌드에서 데모 경로는 열리지 않는다.

공유 저장 흐름을 확인하려면 Docker에서 `pnpm db:start`를 실행한다. `pnpm test:api`는 전용 localhost 프로젝트의 빈 소유자 테이블에서만 테스트 계정 두 개를 만들고 종료 후 삭제한다. 방화벽 또는 Docker 네트워크 설정으로 개발용 포트를 loopback에만 노출한다. `apps/web/.env.example`를 참고해 로컬 URL과 공개 키만 환경에 넣는다. 실제 웹 OAuth는 공급자 설정, 허용 callback, 운영자 UUID 등록이 필요한 별도 검증 대상이다. 단일 소유자에게만 GitHub를 연결하고 기존 기록으로 로그인하는 순서는 [배포와 운영](docs/deployment-operations.md#github-로그인-활성화)에 있다.

정적 검사와 테스트는 `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm build:web`로 실행한다. PGlite 테스트는 SQL/RLS를 검증하며 로컬 Auth/PostgREST는 `pnpm test:api`로 따로 검증한다. 브라우저는 Chromium 설치 후 `pnpm test:e2e`를 실행한다.

## 데스크톱과 백업

`pnpm dev:desktop`은 로컬 Vite와 Tauri 셸을 실행한다. `pnpm build:desktop`은 현재 OS용 번들을 만든다. 공급자가 준비되기 전에는 실제 OAuth 복귀를 검증할 수 없다. 데스크톱 callback은 `nextrole://auth/callback`이며 Google·GitHub 인증은 시스템 브라우저를 사용한다.

설정에서 암호화 백업을 내보낼 수 있다. 복구 검증은 `NEXT_ROLE_BACKUP_PASSWORD`를 로컬에서 설정한 뒤 `pnpm ops:restore --check <파일>`을 사용한다. 전용 로컬 Supabase의 빈 대상에 테스트 복원할 때만 `pnpm ops:restore --apply <파일> <소유자 UUID>`를 사용한다. 기존 데이터를 덮어쓰지 않는다.
