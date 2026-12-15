# 기술 설계

## 결정

Next Role은 **Mac·Windows Tauri 앱을 기본 사용 경로로 유지**하고, 같은 React 화면을 **Vercel Hobby에 정적 웹앱으로 배포**한다. 모바일은 Safari 등에서 반응형 웹으로 접속한다. Vercel은 화면을 배포할 뿐이고, 공고·일정·문서 버전의 원본은 **Supabase Free의 Postgres**에 하나만 둔다. 로그인은 Supabase Auth의 소유자 계정 하나에 Google과 선택적 GitHub 인증 수단을 연결하고, PDF·로고는 비공개 Supabase Storage에 둔다.

이전 설계의 로컬 SQLite, 로컬 전용 파일 저장, 단일 Rust DB 워커는 운영 경로에서 제거한다. 브라우저와 Tauri가 서로 다른 파일을 동기화하지 않고 같은 원격 DB를 읽고 쓴다. 상시 Rust API 서버, Vercel Functions, Next.js·SSR, 모바일 네이티브 앱, 오프라인 편집 큐는 초기 범위가 아니다. Rust는 Tauri의 OS 연동이나 필요가 확인된 로컬 작업에 사용한다. 공통 업무 규칙은 양쪽 클라이언트가 접근하는 Postgres에서 관리한다.

| 계층 | 선택 |
| --- | --- |
| UI | React 19, TypeScript, Vite, pnpm, @oddmash/ui, Tailwind CSS 4 |
| 데스크톱 | Tauri 2, macOS WKWebView 및 Windows WebView2, 동일 웹 번들을 로컬 자산으로 내장 |
| 웹 | 개인 Vercel Hobby 프로젝트, Vite SPA 정적 배포 |
| 인증·데이터 | Supabase Auth(Google 기본, 연결 후 GitHub), Postgres, 인증된 Data API/SQL RPC, private Storage |
| 테스트 | Vitest와 실제 브라우저 UI, 로컬 Supabase DB/RLS 통합 테스트, Mac·Windows 설치본 OAuth 테스트 |

## 코드와 실행 환경

```mermaid
flowchart TD
  Desktop["Mac·Windows Tauri"] --> UI["공유 React 앱"]
  Vercel["Vercel 웹·모바일"] --> UI
  UI --> Auth["Supabase Auth"]
  UI --> Data["Supabase Postgres · Storage"]
```

| 경로 | 책임 |
| --- | --- |
| apps/web/src/app/ | 공유 React 진입점, 라우팅, 테마, 인증 전후 화면 |
| apps/web/src/features/ | 공고·제출 자료·통계 등 UI/폼. 집계 규칙을 중복 계산하지 않는다. |
| apps/web/src/platform/ | 공통 게이트웨이와 타입 DTO, 브라우저/Tauri 인증 및 다운로드 어댑터. Mock은 테스트·합성 데이터 화면 전용. |
| apps/web/vercel.json | Vite SPA 라우트 rewrite, 보안 헤더. Git 연동과 실제 프로젝트 설정은 [배포·운영](deployment-operations.md) 기준. |
| apps/desktop/src-tauri/ | Tauri 설정, 시스템 브라우저, deep link, 안전한 세션 보관, 파일 열기. 자체 UI/DB 없음. |
| supabase/migrations/, supabase/tests/ | SQL 스키마, RLS, RPC, seed fixture와 권한·경합 검증 |
| tools/ | 필요할 때 추가하는 운영자 로컬 CLI. Notion 이관과 백업/복원만 수행. 브라우저로 번들되지 않는다. |

Vite를 한 번 빌드하는 동일 앱에서 실행 대상별 어댑터만 고른다. Vercel은 apps/web/dist를 배포하며 Tauri는 데스크톱용으로 빌드된 같은 소스를 패키징한다. OAuth callback 등 실행 대상에 필요한 설정만 다르다. 앱은 URL의 원격 웹 페이지를 WebView에 로드하지 않는다. 별도 React 셸, 프런트 공유 패키지, Boundra는 만들지 않는다.

Oddmash UI 공개 subpath와 토큰을 사용한다. Tailwind는 레이아웃과 간격에 적용하고 Preflight 없이 시작한다. Styles CSS는 한 번만 로드하고 라이트/다크는 data-om-theme으로 전환한다. 실제 공용 컴포넌트 결함만 최소 재현과 회귀 검증을 붙여 Oddmash UI에 별도 수정한다. 범용 일정은 Oddmash UI의 ScheduleCalendar에 두고, Next Role은 한국어 라벨과 마감·전형 데이터, 상세 링크를 연결한다. npm 정식 릴리스 전에는 검증한 Oddmash UI 커밋에서 빌드한 패키지 아카이브를 사용한다. Windows에서 실패한 Git 의존성의 prepare를 소비자 설치 중 실행하지 않는다. 릴리스 후에는 npm 버전으로 돌아간다. Next Role 전용 화면은 개인 레포에 남긴다.

## 권한과 로그인

저장·업로드 또는 미저장 입력이 있을 때 macOS·Windows의 창 닫기와 앱 종료를 OS에서 가로챈다. 이 경계의 `set_leave_guard` IPC는 메인 창에서 미저장 여부와 저장 진행 여부만 받아 해당 앱 프로세스의 메모리에 보관한다. 데이터·파일·인증에 접근하지 않는다. 진행 중이면 종료를 보류하고, 미저장 초안만 있는 경우 확인 후 종료한다. 웹은 같은 상태로 앱 내부 이동과 브라우저의 기본 이탈 확인을 제어한다. 합성 폼에서 취소 후 입력 보존, 저장 성공 후 이동, 저장 중 닫기, 닫기 확인의 취소·승인을 검증한다.

- 가입 초기화 단계에서 운영자가 본인 Google 계정으로 최초 로그인해 Auth 사용자 UUID를 얻는다. DB와 파일 권한은 그 전까지 모두 거부된다. 운영자가 해당 UUID를 내부 owner 테이블에 직접 등록하고, 가능하면 신규 가입을 비활성화한 뒤 기존 로그인 재성공을 검증한다. 신규 가입 차단 UI나 이메일 문자열만 접근 제어로 사용하지 않는다.
- GitHub는 소유자가 로그인한 상태에서 설정의 GitHub 연결로 추가한다. 연결 시작의 사용자 ID와 복귀 후 인증 서버의 사용자 ID 및 GitHub identity가 일치해야 성공으로 표시한다. 이메일 주소로 제품 데이터를 합치거나 소유자 ID를 변경하지 않는다. 로그인 화면에 두 버튼을 기본으로 노출한다. [공급자 설정과 계정 연결](deployment-operations.md#github-로그인-활성화)이 실제 로그인에 필요하며, 준비 중에는 GitHub 버튼을 숨길 수 있다.
- 모든 제품 테이블과 Storage의 서버 측 규칙은 **인증된 대상 UUID + 레코드/경로 소유권**을 검사한다. 미로그인 사용자·연결되지 않은 타 계정·다른 소유자 ID 조작은 전부 거부한다. owner 테이블은 앱 클라이언트에서 쓰거나 조회할 수 없다. 읽기 view는 security_invoker 또는 동등한 RPC를 사용한다.
- 공고 생성과 체크리스트처럼 여러 변경을 포함하는 작업은 인증된 SQL RPC로 원자적으로 처리한다. 규칙이 있는 필드의 직접 테이블 변경은 허용하지 않는다. 권한 제어가 필요한 쓰기 함수는 전용 최소권한 소유 역할, 고정 search_path, schema-qualified 참조, 명시한 EXECUTE 권한을 쓰고 함수 내부에서 auth.uid()와 대상 소유권을 검증한다. 익명 및 기본 공개 함수 권한을 제거한다. 읽기에는 RLS를 우회하는 뷰나 서비스 키를 쓰지 않는다.
- 앱에 들어가는 값은 Supabase URL과 publishable key만이다. Google·GitHub OAuth secret은 Supabase 설정, 관리자 키와 DB 접속값은 로컬 운영 환경에만 둔다. Vite/Vercel 공개 환경변수와 Tauri 설치본에 privileged key를 넣지 않는다. 세션·문서명·공고 내용은 로그나 분석 서비스로 보내지 않는다.
- **웹**은 Supabase OAuth PKCE와 Vercel의 고정 HTTPS /auth/callback을 사용한다. callback 코드를 한 번 교환하고 URL을 비운다. Supabase SDK가 브라우저의 영구 저장소에 세션을 보관하고 유효한 갱신 토큰으로 세션을 자동 갱신한다. 시작할 때 일시적인 네트워크 오류로 세션을 확인하지 못하면 기존 세션을 지우지 않고 재시도 화면을 보여준다. 임시 Vercel preview origin은 운영 Auth allowlist에 와일드카드로 넣지 않는다.
- **Tauri**는 OAuth 제공자 화면을 시스템 브라우저에서 열고 고정 custom scheme(nextrole://auth/callback)으로 code를 받는다. Supabase redirect 설정에 정확한 경로를 둔다. PKCE verifier는 로그인 시작 설치본과 연결하고, 콜드 스타트·앱 실행 중·중복 callback·취소·만료를 처리한다. query, scheme, host, path 및 진행 중 인증 여부를 확인한 뒤 교환한다. 데스크톱 SDK의 storage adapter는 OS 보안 저장소를 사용한다. 영속화하는 인증 상태와 cold start용 PKCE verifier를 임시 로컬 파일이나 WebView localStorage에 평문으로 쓰지 않는다. 보안 저장 실패 시에는 앱을 다시 열 때 재인증한다. Windows 설치본의 protocol 등록과 single-instance 전달을 실제로 검증한다.

## 공용 데이터 계약

클라이언트에는 Supabase에서 생성한 DB 타입과 도메인 DTO를 사용한다. 행 식별자와 권한을 Postgres가 검증한다. 변경마다 expectedRevision을 주고 충돌 시 최신 기록과 입력을 나란히 확인할 수 있게 한다. 넓은 검색·오래된 읽기 요청은 최신 결과만 적용한다. Mutation은 멱등 request UUID와 확인된 결과로 중복을 막고, 응답을 못 받은 경우 요청 키로 결과 존재부터 확인한다. 성공 후 관련 목록·상세·통계를 다시 읽는다. 다른 기기는 화면 다시 열기·포커스 복귀·수동 갱신 시 최신 상태를 읽으며 Realtime은 필수로 넣지 않는다.

| RPC/조회 단위 | 업무 |
| --- | --- |
| workspace_edit_application | 상세 편집의 기본 정보, 지원일 입력, 체크리스트 이름 변경을 하나의 트랜잭션에 기록한다. SECURITY INVOKER가 기존 workspace_change의 소유자·리비전 경계 안에서 변경을 순서대로 실행한다. 추가 테이블 접근 권한 없이, 하나라도 실패하면 전체 편집을 롤백한다. 기존 클라이언트와 가져오기의 5개 인수 호출을 유지한다. 순서 변경이 있을 때만 6개 인수 호출을 쓰며, 소유자 및 리비전을 확인하고 같은 공고·전형·섹션 안에 속한 전체 항목 순서인지 검증한다. 역시 이름과 지원일을 포함한 한 트랜잭션으로 저장한다. |
| application_list/get/create/update | 검색·필터·보관. 생성 시 회사 선택/생성과 지원 체크리스트를 같은 트랜잭션에 기록. |
| company_list/update, application_record_submission, application_set_outcome | 회사 조회/편집, 지원일 및 명시 결과 기록. 상태는 서버 계산. |
| stage_create/update, checklist_create/update/delete, question_create/update/delete | 단계·회차·면접 처리. 같은 공고·전형 범위를 검증하고 전형은 삭제 대신 취소. |
| document_list/create/update, document_version_create_link/reserve/finalize, submission_link/unlink | 제출 자료 버전·파일 승인·공고 연결. 기존 파일/링크는 덮어쓰지 않는다. |
| workspace_schedule, workspace_insights | 서울 시간 일·주·월 범위 일정·임박 마감·코호트 통계. [데이터 모델](data-model.md)의 규칙과 일치. |

오류 분류는 AUTH_REQUIRED, ACCESS_DENIED, INVALID_INPUT, NOT_FOUND, REVISION_CONFLICT, BACKEND_UNAVAILABLE, UPLOAD_FAILED. 저수준 SQL·URL·토큰은 화면에 보이지 않는다. 원격 요청 실패를 빈 공고나 빈 통계로 처리하지 않고, 아직 저장되지 않은 입력을 탭 메모리 안에 유지한다. 첫 버전은 오프라인 작성·조회 캐시·백그라운드 큐를 제공하지 않는다.

## 파일과 복구

초기 Notion 이관의 호스팅 경로는 운영자 CLI만 사용한다. 명시한 프로젝트 ref, TLS 검증을 적용한 Postgres 연결과 같은 Supabase 프로젝트의 private Storage를 사용한다. 한 트랜잭션에서 제품 테이블을 잠그고 소유자와 빈 대상 여부를 확인한다. 동일 데이터의 재실행은 계획 행과 파일 해시 대조로 끝난다. SQL·Storage의 앱 권한을 새로 부여하지 않으며 연결 정보는 배포 환경이나 앱에 넣지 않는다. 합성 테스트에서 다른 프로젝트, 공개 버킷, 기존 편집, 첨부 불일치를 차단하는지 확인한다.

PDF/로고는 private bucket에 저장하고, 파일 키는 Postgres가 생성한 owner UUID 및 무작위 객체 ID를 사용한다. 버전 ID가 참조하는 파일은 불변이다. 앱의 정상 흐름은 예약 → 제한된 예약 경로로 인증 업로드 → 서버에서 소유권·객체 존재·크기/형식 메타데이터 확인 → 버전 확정이다. 누락 파일은 확정하지 않는다. 업로드 RLS는 유효한 예약에만 INSERT를 허용하고 기존 객체 UPDATE/삭제를 클라이언트에 열지 않는다. 실패한 업로드는 만료 예약과 미참조 객체를 운영자가 대조한 후 정리한다.

앱은 PDF 최대 25 MiB, PNG/JPEG/WebP 로고 최대 1 MiB를 검사하고 bucket에서도 허용 용량과 MIME을 제한한다. 업로드 선언 MIME을 내용 검증과 동일시하지 않는다. 클라이언트에서 파일 시그니처를 추가 확인하고, PDF는 다운로드로만 제공한다. 로고는 허용된 래스터 포맷으로만 렌더한다. 파일은 SDK의 인증된 다운로드로 가져오며 공개 URL을 만들지 않는다. 외부 도메인 리소스 자동 fetch, 공개 버킷, 임의 네이티브 파일 읽기는 제공하지 않는다.

백업은 DB 논리 덤프와 Storage 객체 복사본을 별개로 만들고 하나의 manifest로 묶는다. 운영·복구 세부 조건은 [배포·운영](deployment-operations.md)을 따른다.

공식 참고. [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Storage 권한](https://supabase.com/docs/guides/storage/security/access-control), [OAuth 리다이렉트](https://supabase.com/docs/guides/auth/redirect-urls), [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [Tauri Deep Linking](https://v2.tauri.app/plugin/deep-linking/).

## 외부 캘린더

Next Role 일정의 원본은 Supabase이며 Google은 일정을 단방향으로 받는다. Vercel의 캘린더 함수는 기존 Supabase 로그인과 별도로 Google 동의를 진행한다. 인증된 소유자 세션으로 기존 일정 RPC를 재사용하고, 서비스 키는 연결·OAuth 상태와 동기화 잠금에만 사용한다. 일반 클라이언트 권한은 넓히지 않는다. 별도 Google 계정과 비밀 설정, 데이터 전송 범위, 취소·해제 동작은 [Google 캘린더 연동](google-calendar.md)에 정의한다.

## 공고 일괄 가져오기

로그인한 소유자는 구조화된 JSON을 검토한 후 선택한 공고만 저장할 수 있다. 별도 AI 키, DB 관리자 연결 또는 Storage 권한은 제공하지 않는다. 새 RPC는 기존 소유자 확인과 레코드 변경 함수, 기존 RLS 역할을 재사용한다. 원본 ID와 입력 해시만 비공개 매핑에 남기며 새로운 데이터에 직접 접근하는 클라이언트 권한을 추가하지 않는다.

미리보기는 기존 공고와 비교한 결과 및 선택 전 검토 토큰을 돌려준다. 반영 시 DB에서 같은 결과를 다시 계산한다. 공고가 바뀌거나 중복이 생기면 전체를 취소하고 재검토하도록 한다. 새 공고에는 원본 전형·체크리스트를 추가할 수 있지만 기존 공고에서는 기본 정보만 수정한다. 전형과 체크리스트를 자동 병합하지 않는다. 적용은 하나의 트랜잭션이며 롤백 시 매핑도 남지 않는다. 검증은 다른 계정 거부, 쓰기 없는 미리보기, 중복·변경 충돌, 같은 입력 재실행, 배치 롤백을 PostgreSQL 테스트에서 다룬다.

### 템플릿과 제출본 경계

템플릿은 기존 문서 및 텍스트 원문 버전을 사용한다. 전용 RPC는 기존 소유자 권한을 재사용하고 문서 잠금 및 예상 버전으로 편집 충돌을 검증한다. 수정은 새 버전으로 추가하고 보관은 문서의 보관 시각으로 표시한다. 제출 자료 조회에서 텍스트 문서를 제외하며 DB는 파일과 텍스트 버전을 한 문서에 섞거나 텍스트를 제출본에 연결하지 못하게 한다. 백업과 복원 경로는 기존 문서 테이블을 사용한다.

### 자료 추가와 체크리스트 편집

새 PDF는 기존 제출본 첨부 RPC를 사용한다. `workspace_attach_document_link`는 자료 묶음, 첫 외부 링크 버전, 선택한 공고 연결을 같은 트랜잭션에서 처리한다. 브라우저는 같은 입력의 재시도에 자료 ID를 재사용한다. 로그인 사용자의 소유권, 공고 리비전, 중복 요청의 자료와 버전을 서버에서 확인한다.

체크리스트 삭제는 공고 편집의 초안이다. 삭제 목록을 전달할 때만 `workspace_edit_application`의 일곱 인자 버전을 호출한다. 기존 공고 저장과 순서 검증을 먼저 실행하고, 같은 공고와 소유자의 체크리스트 항목을 그 트랜잭션 안에서 삭제한다. 기존 다섯·여섯 인자 API는 유지한다. 합성 PGlite 데이터에서 정상 저장과 실패 시 롤백을 확인한다.

## 외부 AI 연결

Next Role은 로그인한 소유자가 허용한 외부 AI에 원격 MCP 서버 `/api/mcp`를 제공한다. ChatGPT는 고정 CIMD 문서와 공식 콜백을 사용한다. 별도로 설정한 단일 공개 OAuth 클라이언트도 연결할 수 있다. MCP 자격 증명은 전용 OAuth 흐름에서 S256 PKCE와 리소스 주소에 묶고, 해시만 저장한다. 기존 Supabase 로그인 토큰은 동의 요청에서 소유자 확인에 쓰이며 외부 AI로 전달되지 않는다.

| 도구 | 접근 범위 |
| --- | --- |
| `search_applications` | 보관되지 않은 공고 최대 25건의 회사, 제목, 상태, 마감일, Next Role 링크 |
| `list_schedule` | 서울 날짜 기준 최대 42일의 공고 마감·전형 일정. 최대 50건을 반환하고 초과 여부를 표시 |
| `create_application_draft` | 공고 요약 필드를 임시 저장한 뒤 소유자 전용 검토 링크 반환. 공고 저장과 기존 공고 반영은 일괄 가져오기에서 직접 선택 |

데이터베이스는 전용 서버 RPC로 읽기 항목을 제한한다. 외부 AI에는 원본 메모, 전형 질문, 회의 참여 링크, 문서 또는 Storage 권한을 제공하지 않는다. 초안 발급은 연결별로 동일 입력을 재사용하고 검토 기한은 7일이다. 만료된 초안은 조회할 수 없으며 새 초안을 만들 때 정리된다. 설정에서 연결을 해제하면 발급한 코드, 접근·갱신 토큰, 남은 초안이 함께 삭제된다. Dot에서 알림을 요청하면 MCP Events로 마감 임박 이벤트를 구독할 수 있다.

운영에서 연결을 열기 전에 아래 순서로 확인한다.

1. 합성 데이터 환경에서 마이그레이션을 적용한다. `NEXT_ROLE_MCP_ORIGIN`에 해당 HTTPS 사이트 주소, `NEXT_ROLE_MCP_SERVICE_KEY`에 서버 전용 Supabase 비밀 키를 설정하고 `VITE_NEXT_ROLE_AI_ENABLED=true`를 빌드에 전달한다. Google 캘린더와 같은 Supabase를 사용하는 배포는 기존 서버 전용 `CALENDAR_SUPABASE_SERVICE_KEY`를 재사용할 수 있다. ChatGPT는 예제의 공식 클라이언트와 콜백을 사용한다.
2. ChatGPT의 **Plugins → Add custom MCP server**에서 `https://<Next Role 주소>/api/mcp`를 추가한다. CIMD와 OAuth가 선택 가능한 계정에서 Next Role 로그인 후 동의 화면과 콜백을 확인한다.
3. 합성 공고 조회, 일정 조회, 검토 링크 열기, 연결 해제 후 재호출 차단을 검증한다. 운영 확정 전까지 실제 기록으로 시험하지 않는다. 연결을 중단할 때는 서버 환경변수 또는 연결을 비활성화한다. 기존 공고와 가져오기 기능은 유지된다.


### 마감 임박 알림

Dot에서 오늘이나 내일 마감할 미지원 공고를 알려 달라고 요청하면 `application.deadline_soon`을 구독한다. Vercel Cron은 한국 시간 오전 9시대에 하루 한 번 실행한다. 회사와 공고 이름, 마감일, 상세 링크만 전송한다. 같은 공고의 마감 시각이 같으면 구독별로 한 번만 처리한다. 이미 지원했거나 종료·보관된 공고는 제외한다.

운영에서 `CRON_SECRET`과 서버 전용 32바이트 암호화 키가 준비되면 이벤트가 활성화된다. `NEXT_ROLE_MCP_EVENT_KEY`를 지정하거나 기존 `CALENDAR_TOKEN_KEY`를 사용할 수 있다. 서명 키는 암호화해 저장하고, 검증된 HTTPS 콜백의 공인 IPv4로 연결을 고정한다. 단일 소유자는 활성 구독을 최대 네 개 만들 수 있다. 연결 해제 시 구독과 전송 기록을 함께 삭제한다.

### AI 공고 발굴과 자동 등록

예약 실행에서 AI가 공개 채용 공고를 확인하고 적합한 항목을 `add_discovered_application`으로 추가한다. 운영자가 서버에서 `NEXT_ROLE_MCP_AUTO_ADD_ENABLED=true`로 켠 경우에만 기존 Next Role OAuth 연결에서 사용할 수 있다. 서버 RPC는 연결 소유자를 확인한 다음 일반 등록과 같은 입력·체크리스트 생성 경로에서 새 공고만 `reviewing`으로 등록한다. 중복 또는 확인이 필요한 기존 기록은 건너뛴다. HTTPS 원문 링크와 회사명, 공고명, 추천 근거를 필수로 받고 지원일, 제출 자료, 전형 결과는 전달받지 않는다. Supabase 서비스 역할만 이 RPC를 호출할 수 있다.

예약 실행의 초기 기준은 대구·수도권·국내 원격의 신입 및 주니어 프론트엔드이며, React·TypeScript와 현재 경력 수준을 기준으로 선별한다. 병역특례는 공고 원문에서 확인한 경우에만 추천 근거에 표시한다. 회사 채용 페이지나 신뢰할 수 있는 채용 플랫폼의 공개 원문에서 접수 상태를 확인한 건을 하루 최대 5건 등록한다. 연동 도구가 활성화된 뒤 한국 시간 오전 10시 일일 예약을 등록하고, 운영에서 신규 등록과 중복 건너뛰기를 확인한다.

#### 자동 등록 공고의 회사 로고

공고를 찾는 AI는 회사 공식 사이트나 회사가 운영하는 채용 페이지에 게시된 회사 로고의 직접 HTTPS 이미지 URL을 선택적으로 전달한다. 출처가 불명확하면 URL을 생략한다. 서버가 공인 주소를 확인해 리디렉션 없이 받으며, 기존 로고와 동일하게 1 MiB 이하 PNG·JPEG·WebP만 전용 비공개 Storage에 저장한다. 브라우저에는 기존 회사 로고 경로로 이미지를 제공한다. 서비스 역할 전용 RPC는 등록한 공고의 소유권과 Storage 객체의 MIME·용량을 검증하고 로고가 없는 회사에만 연결한다. 이미지 등록에 실패해도 공고 등록 결과는 유지되며, 자동 등록 응답에 로고 결과를 별도로 표시한다.
