# 기술 설계

## 결정

**Mac용 Tauri 2 데스크톱 앱**으로 만든다. 화면은 React 19 + TypeScript + Vite, 시맨틱 HTML과 CSS Modules, 저장과 업무 규칙은 Rust + SQLite(rusqlite)다. 이전 기획의 Fastify, Node 내장 SQLite, localhost 운영 포트는 폐기한다. Vite 개발 서버만 개발 중 사용하며, 설치본은 프런트 번들을 내장하고 HTTP 서버, Node 런타임, 로그인, 클라우드에 의존하지 않는다. 기본 지원 대상은 사용자의 Apple Silicon Mac이다.

Tauri는 macOS의 WKWebView를 사용한다. 기존 React 기반 UI를 유지하면서 브라우저 엔진을 앱에 따로 번들하지 않지만, Chrome에서 문제가 없어도 Mac 앱에서 확인해야 한다. Electron은 Chromium 일관성이 필요한 경우에만 재검토한다. 전 화면 Rust GUI(예: Iced)나 Rust/WASM(예: Leptos)은 학습 목표가 우선이거나 WKWebView가 실제 장애가 될 때 다시 본다. 제품의 주요 UI인 공고 표, 폼, 주간 달력은 익숙한 웹 도구로 구현하고, Rust를 저장과 업무 규칙에 집중시킨다. Rust HTTP 서버는 브라우저 접근·다른 기기 접근이 새 요구가 될 때만 고려한다. 비교 대상은 설치본 크기·실행 직후 RSS·첫 실행 시간이며, 첫 실제 번들에서 같은 Mac과 fixture로 측정하고 사전에 이점을 수치로 단정하지 않는다.

| 계층 | 선택과 이유 |
| --- | --- |
| UI | React 19, TypeScript, Vite, pnpm. HTML 버튼·입력·체크박스·표, CSS Modules와 전역 CSS 변수로 시작한다. 컴포넌트 키트·Tailwind·차트 패키지는 기본 의존성에 넣지 않는다. 공고 표와 주간 일정은 시맨틱 HTML/CSS로, 비교 막대는 HTML/CSS와 수치 레이블로 구현한다. 복잡한 접근성 위젯은 필요성이 확인될 때 검증된 프리미티브를 선택한다. |
| IPC | Tauri 2 명령, Rust DTO + serde. Serde와 소수의 TS DTO, 양쪽에서 읽는 합성 JSON 계약 테스트로 시작한다. 타입 중복 관리 부담이 실제로 생기면 Rust에서 생성하는 방식을 다시 평가한다. 숫자·enum·날짜는 Rust에서 재검증한다. |
| 도메인 | Rust stable, 2024 edition. 상태·일정·통계·제출 버전 규칙의 단일 소유자. chrono/chrono-tz로 KST 날짜와 UTC 시각을 구분한다. |
| 저장소 | rusqlite bundled + backup. 운영 OS의 SQLite 버전에 동작이 좌우되지 않으며 외부 DB나 ORM이 필요 없다. Rust core의 use case 단위 저장소 포트만 구현한다. |
| 구조 검증 | Rust crate/module 가시성과 컴파일러, TS에서 IPC 직접 호출을 한 곳으로 제한하는 ESLint 규칙. Boundra는 도입하지 않는다. |
| 빌드·검증 | pnpm-lock.yaml, Cargo.lock, 공식 지원 조합의 Node/pnpm 안정 패치 및 rust-toolchain.toml 고정. Vitest, cargo test, Clippy, Playwright의 브라우저 UI 검증 + Mac Tauri 실기 확인. |

프런트엔드 의존성을 추가할 때는 해결하려는 구체적인 동작, 기본 브라우저 기능으로 해결할 수 있는지, WKWebView 검증 항목을 함께 적는다. 공유 디자인 시스템 또는 별도 프런트 패키지 레이어는 현재 범위에 없다.

## 의존 방향

```mermaid
flowchart TD
  Web["React · HTML/CSS"] --> Bridge["Tauri IPC"]
  Bridge --> Core["Rust 도메인"]
  Bridge --> Store["SQLite · 파일 저장소"]
  Store --> Core
  Cli["이관·복구 CLI"] --> Store
```

| 경로 | 소유하는 것 |
| --- | --- |
| apps/desktop/src/app/ | 앱 셸과 라우팅, 전역 토큰, 화면 연결. |
| apps/desktop/src/features/ | applications, documents, insights 등 실제 필요한 화면·훅·표시 형식을 기능별로 둔다. 초기에는 applications만 만든다. |
| apps/desktop/src/platform/ipc/ | 명령 이름, TS DTO, typed client, Tauri 및 브라우저 테스트 어댑터. 실제 invoke는 여기 한 곳에서만 import한다. |
| apps/desktop/src-tauri/ | Tauri 앱 진입점, 사용자 선택 파일, 명령 allowlist와 권한, 앱 워커. 기능 규칙이나 SQL을 두지 않는다. |
| crates/next-role-core/ | CRUD use case, 엔티티/값 타입, 상태·일정·통계, 저장소 포트, Rust DTO. Tauri, rusqlite, 파일 I/O에 의존하지 않는다. 기본적으로 내부 모듈은 private. |
| crates/next-role-storage/ | rusqlite 저장소, SQL migration, 트랜잭션, 파일 blob, 백업·복구. core를 참조한다. |
| crates/next-role-cli/ | NR-06 이후 추가. 실제 Notion 네트워크 실행과 운영 명령만. core와 storage를 재사용하며 GUI나 Tauri를 링크하지 않는다. |

데이터 전이는 UI → typed IPC → command → use case → repository → SQLite 방향. 앱은 DB 핸들을 가진 워커 하나에 작업을 넘기고 결과를 비동기로 기다린다. 첫 버전에는 커넥션 풀이나 병렬 쓰기 없음. 작업 대기열은 최대 64개, 포화/잠금은 DB_BUSY로 표준화한다. 큰 PDF 복사·해싱·원격 추출·백업은 UI 스레드에서 돌리지 않는다. 이관·복원은 앱을 종료한 뒤 CLI를 단독 실행하고 별도 프로세스 잠금으로 중복 실행을 차단한다.

## 구조 검증

- Rust core는 Tauri·rusqlite와 I/O에 의존하지 않는다. storage는 core를 참조한다. 데스크톱 셸과 후속 CLI만 두 crate를 연결한다. 업무 규칙이 화면 또는 IPC 어댑터에 중복돼서는 안 된다.
- 프런트 기능은 같은 앱 패키지에 두고 공개 재사용이 실제로 필요한 경우에만 공통 모듈을 만든다. invoke 직접 import는 IPC 어댑터만 할 수 있도록 ESLint로 검증한다. Rust와 TS에서 같은 합성 JSON으로 오류 및 날짜 구조가 일치하는지 테스트한다.
- Boundra는 TS 기능 수와 교차 참조가 늘어나 기존 경계만으로 불충분하다는 증거가 나오면 재검토한다. Oddmash UI 및 다른 UI 키트도 개별 요구가 생기기 전에는 설치하지 않는다.

## IPC 계약

요청 루트는 invoke('command_name', { input })이다. 성공은 형식화된 결과를 반환, 실패는 {code,message,fieldErrors?,requestId}를 reject한다. 요청의 JSON 필드는 camelCase. PATCH 성격인 입력은 필드 누락 = 유지, null = 삭제이며 serde에서 구분한다. 변경 명령 요청에 expectedRevision을 넣고 성공 후 새 revision을 내려준다. 결과, 제출 링크는 부모 공고 revision을 쓴다. 대기나 충돌 상태에서 자동 데이터 덮어쓰기를 하지 않는다. 목록 기본 50, 최대 100, 커서 및 정렬 규칙은 [데이터 모델](data-model.md)에서 관리한다.

| 명령 | 책임 |
| --- | --- |
| app_info | 버전, 스키마 버전, 저장소 준비 여부. 예외의 원시 SQL 및 경로는 반환하지 않는다. |
| applications_list/get/create/update | 조회·검색·필터·메타데이터 수정·보관. 신규 공고와 체크리스트를 한 트랜잭션으로 생성. companyId/companyName 중 하나. create는 requestId 중복을 방지한다. |
| companies_list/update, company_logo_import/remove | 회사 선택·이름·로고. 수동 변경이 여러 공고에 영향을 주는 경우 안내. |
| application_record_submission, application_set_outcome | 제출일 기록, 명시된 최종 결과 변경. 수정 시 상태를 다시 산출한다. |
| stage_create/update, checklist_create/update/delete, question_create/update/delete | 공고·전형 참조를 검증하고 유형·회차별 기록. 전형은 취소 후 기록 보존. |
| documents_list/create/update, document_version_create_link, document_version_import_pdf, document_version_save_copy | 자료와 새 버전, 원본 바이트나 URL 불변, 복사 저장. |
| submission_link/unlink | 버전과 공고 연결. 같은 버전 추가는 멱등. |
| calendar_get, deadlines_list, insights_get | 월요일~일요일, 임박 마감 8개, 지원일 필터별 집계. UI는 집계 재계산 금지. |

오류 코드 INVALID_INPUT, NOT_FOUND, INVALID_TRANSITION, REVISION_CONFLICT, DB_BUSY, STORAGE_UNAVAILABLE, UNSUPPORTED_MEDIA, FILE_TOO_LARGE를 공통 DTO에 고정한다. nullable과 생략, 잘못된 enum/날짜, 여러 탭에 해당하는 동시 수정, 실패 후 재시도 시 입력 보존을 테스트한다. 개발 웹 브라우저는 명시적 mock 모드에만 연결하며 이를 영구 저장용 앱으로 배포하지 않는다.

## 로컬 데이터 경계

- WKWebView는 로컬 번들만 렌더한다. 외부 링크는 Rust에서 http(s)를 검증하고 시스템 브라우저로 넘긴다. 원격 페이지 탐색, 범용 shell·파일 읽기·SQL 실행·네트워크 IPC를 노출하지 않는다. 앱 전용 명령도 AppManifest에 명시하고 capability를 main 창과 필요한 명령만으로 제한한다. 운영 CSP를 적용하고 로컬 권한·네비게이션·번들에 dev URL이 남지 않는지 Mac 설치본에서 검증한다.
- PDF/로고는 Rust 쪽 파일 선택 대화상자로 받은 파일만 처리한다. 프런트로 시스템 경로·바이너리를 전달하지 않는다. PDF는 25 MiB, PNG/JPEG/WebP 로고는 1 MiB 한도와 형식 검증. DB 내부 난수 ID로만 blob을 찾는다. 로고 표시는 앱 로컬에서 검증한 이미지 썸네일만 제공한다. PDF는 검증한 목적지에 복사하여 내보내고 WebView에서 직접 열지 않는다.
- Mac 기본 루트는 ~/Library/Application Support/Next Role. NEXT_ROLE_DATA_DIR 절대경로 override를 CLI와 테스트에 동일하게 적용한다. 소스 checkout 아래 쓰기 금지. 본인 전용 접근으로 DB, files, backups, imports를 분리한다. WAL, foreign_keys=ON, busy_timeout 5초, 준비된 SQL, 인덱스와 짧은 트랜잭션 사용. SQL migration은 checksum·버전을 확인하고 변경 전 정상 백업을 확보한다.
- 파일은 생성 경로에 staging하여 해시와 길이를 확인하고 rename 후 DB에 연결한다. DB 롤백이나 프로세스 중단으로 생긴 고아 후보는 진단만 하고 자동 삭제하지 않는다. 데이터 디렉터리 파일은 DB 내 참조를 가진 경우에만 앱이 내보낼 수 있다. 앱은 운영 로그에 기록 본문·파일명·인증값을 남기지 않는다. 평문 로컬 데이터이므로 OS 권한이나 디스크 암호화를 대체하지 않는다.

## 복구

SQLite Online Backup API로 스냅샷을 만들고 참조된 파일·해시·스키마 버전을 모아 foreign_key_check/integrity_check까지 통과하면 최종 백업으로 rename한다. live WAL 파일을 개별 복사하지 않는다. 복구는 앱 종료 → 새 데이터 디렉터리로 스테이징·검증 → 현재 데이터 보존 이름으로 이동 → 교체 → 재시작·PDF/통계 대조 순이다. 대상이 미래 스키마이거나 체크섬이 틀리면 원본은 수정하지 않는다. 디스크 장애에 대비한 백업은 다른 저장소에 복사할 수 있게 한다.

참고. [Tauri 프로세스](https://v2.tauri.app/concept/process-model/), [Tauri IPC](https://v2.tauri.app/concept/inter-process-communication/), [Tauri capabilities](https://v2.tauri.app/security/capabilities/), [rusqlite backup](https://docs.rs/rusqlite/latest/rusqlite/backup/), [Tauri 프런트엔드 구성](https://v2.tauri.app/start/frontend/), [Iced](https://iced.rs/).
