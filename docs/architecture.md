# 기술 설계

## 결정

**Mac용 Tauri 2 데스크톱 앱**으로 만든다. 화면은 React 19 + TypeScript + Vite와 **@oddmash/ui**, 저장과 업무 규칙은 Rust + SQLite(rusqlite)다. 이전 기획의 Fastify, Node 내장 SQLite, localhost 운영 포트는 폐기한다. Vite 개발 서버만 개발 중 사용하며, 설치본은 프런트 번들을 내장하고 HTTP 서버, Node 런타임, 로그인, 클라우드에 의존하지 않는다. 기본 지원 대상은 사용자의 Apple Silicon Mac이다.

Tauri는 macOS의 WKWebView를 사용한다. 기존 React 기반 UI를 유지하면서 브라우저 엔진을 앱에 따로 번들하지 않지만, Chrome에서 문제가 없어도 Mac 앱에서 확인해야 한다. Electron은 Chromium 일관성이 필요한 경우에만 재검토한다. Rust 네이티브 UI는 Oddmash UI를 포기해야 하고, Rust HTTP 서버는 브라우저 접근·다른 기기 접근이 새 요구가 될 때만 고려한다. 비교 대상은 설치본 크기·실행 직후 RSS·첫 실행 시간이며, 첫 실제 번들에서 같은 Mac과 fixture로 측정하고 사전에 이점을 수치로 단정하지 않는다.

| 계층 | 선택과 이유 |
| --- | --- |
| UI | React 19, TypeScript, Vite, pnpm. @oddmash/ui의 공개 컴포넌트와 semantic token CSS를 실제 설치한다. 버튼/입력/탭/다이얼로그/체크박스부터 쓰고, 주간 일정·공고 표는 제품 기능으로 구성한다. Oddmash 달력은 날짜 입력에 우선 평가한다. |
| IPC | Tauri 2 명령, Rust DTO + serde. Rust 부가 계약을 TS로 생성하는 ts-rs를 개발 시 사용하고 generated diff를 검사한다. 숫자·enum·날짜는 Rust에서 재검증한다. |
| 도메인 | Rust stable, 2024 edition. 상태·일정·통계·제출 버전 규칙의 단일 소유자. chrono/chrono-tz로 KST 날짜와 UTC 시각을 구분한다. |
| 저장소 | rusqlite bundled + backup. 운영 OS의 SQLite 버전에 동작이 좌우되지 않으며 외부 DB나 ORM이 필요 없다. Rust core의 use case 단위 저장소 포트만 구현한다. |
| 구조 검증 | Boundra는 devDependency로 고정하고 TS 도메인과 public API를 검사한다. Rust의 crate/module 경계는 Rust 컴파일러가 강제한다. |
| 빌드·검증 | pnpm-lock.yaml, Cargo.lock, 공식 지원 조합의 Node/pnpm 안정 패치 및 rust-toolchain.toml 고정. Vitest, cargo test, Clippy, Playwright의 브라우저 UI 검증 + Mac Tauri 실기 확인. |

첫 구현 전에 실제 npm 배포본의 Oddmash UI peer 및 subpath/CSS를 확인한다. 현재 upstream manifest에 공개된 패키지명은 @oddmash/ui다. 모든 외부 패키지는 확인한 버전으로 고정하되 최신 숫자를 명세에서 추정하지 않는다.

## 의존 방향

```mermaid
flowchart TD
  Web["React · Oddmash UI"] --> Bridge["Tauri IPC"]
  Bridge --> Core["Rust 도메인"]
  Bridge --> Store["SQLite · 파일 저장소"]
  Store --> Core
  Cli["이관·복구 CLI"] --> Store
```

| 경로 | 소유하는 것 |
| --- | --- |
| apps/desktop/src/ | 앱 셸, 연결 담당 composition root, UI 토큰·레이아웃 조합만. 도메인 기능은 public API로 사용. |
| domains/applications, domains/documents, domains/insights | TS 화면·훅·표시 형식. 각 도메인에 domain.json과 client/public.ts. 공유된 계약이 실제 필요한 경우에만 shared/public.ts를 내보낸다. 빈 server/mcp 레이어를 만들지 않는다. 초기에는 applications만. |
| packages/ipc/ | 명령 이름, 생성된 TS DTO, 좁은 typed client, Tauri invoke와 브라우저 fixture 어댑터. 실제 invoke는 여기 한 곳에서만 직접 import. 화면은 임의 명령을 호출하지 않는다. |
| apps/desktop/src-tauri/ | Tauri 앱 진입점, 사용자 선택 파일, 명령 allowlist와 권한, 앱 워커. 기능 규칙이나 SQL을 두지 않는다. |
| crates/next-role-core/ | CRUD use case, 엔티티/값 타입, 상태·일정·통계, 저장소 포트, Rust DTO. Tauri, rusqlite, 파일 I/O에 의존하지 않는다. 기본적으로 내부 모듈은 private. |
| crates/next-role-storage/ | rusqlite 저장소, SQL migration, 트랜잭션, 파일 blob, 백업·복구. core를 참조한다. |
| crates/next-role-cli/ | NR-06 이후 추가. 실제 Notion 네트워크 실행과 운영 명령만. core와 storage를 재사용하며 GUI나 Tauri를 링크하지 않는다. |

데이터 전이는 UI → typed IPC → command → use case → repository → SQLite 방향. 앱은 DB 핸들을 가진 워커 하나에 작업을 넘기고 결과를 비동기로 기다린다. 첫 버전에는 커넥션 풀이나 병렬 쓰기 없음. 작업 대기열은 최대 64개, 포화/잠금은 DB_BUSY로 표준화한다. 큰 PDF 복사·해싱·원격 추출·백업은 UI 스레드에서 돌리지 않는다. 이관·복원은 앱을 종료한 뒤 CLI를 단독 실행하고 별도 프로세스 잠금으로 중복 실행을 차단한다.

## Boundra 도입

- 루트 boundra.config.json에서 apps/domains/packages와 루트 TS alias를 실제 레이아웃에 맞춘다. pilot은 applications 하나다. publicApi에는 의도한 client/shared 진입점만 선언하고, 미사용 server/shared는 빈 리스트로 지정한다. 초기에는 도메인 사이 의존을 만들지 않는다. 필요 시 dependsOn과 public entry 사용을 함께 추가한다.
- pnpm exec boundra check-boundaries --root . --format json --min-domains 1 기반으로 시작한다. 이후 실제 도메인 수에 맞춰 minimum을 올린다. JSON 보고서의 해당 경로 및 스캔 파일 수를 검증하며, 0파일·누락된 앱·미해결 alias를 성공으로 처리하지 않는다.
- 첫 PR에서 정상 public import와 실제 TS/TSX 경로의 금지 deep import 대조 fixture를 만들고 후자가 예상 진단을 내는지 확인한다. 이후 CI에서 검사한다. 런타임 Boundra/Zod 레이어를 IPC 위에 추가하지 않는다. TS에서 직접 Tauri 호출을 못 하게 하는 규칙은 ESLint restricted imports로 확인하고, Rust는 crate 의존 허용 목록과 Clippy로 점검한다. Boundra의 Rust CLI가 Rust 소스를 검사한다는 가정은 하지 않는다.
- 릴리스 변경 전 동일 fixture를 재실행해 파일·도메인 커버리지 및 진단 차이를 비교한다. CLI 최초 설치 바이너리는 빌드 도구에만 필요한 의존성이다. 앱 설치본에는 포함하지 않는다. 실제 결함은 Next Role의 가짜 공고 fixture와 공개 가능한 진단으로만 분리해 upstream 후보로 남긴다. 스캔에서 조용히 예외 처리하거나 상위 레포를 같이 바꾸지 않는다.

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

참고. [Tauri 프로세스](https://v2.tauri.app/concept/process-model/), [Tauri IPC](https://v2.tauri.app/concept/inter-process-communication/), [Tauri capabilities](https://v2.tauri.app/security/capabilities/), [rusqlite backup](https://docs.rs/rusqlite/latest/rusqlite/backup/), [Boundra 사용자 가이드](https://github.com/Oddmash/boundra/blob/main/docs/en/user-guide.md), [Oddmash UI 패키지](https://github.com/Oddmash/oddmash-ui/blob/main/package.json).
