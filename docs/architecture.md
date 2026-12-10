# 기술 설계

## 런타임과 코드 경계

Node 24 LTS, pnpm, React + TypeScript + Vite, Fastify, Node 내장 SQLite를 기본으로 한다. 최초 구현 때 Node 24의 지원 버전 내 최신 패치와 pnpm 패치를 확정하고 루트 manifest·lockfile·Node 버전 파일에 고정한다. 내장 SQLite로 네이티브 애드온 및 외부 DB 없이 실행한다. 동기 DB 호출은 소규모 단일 사용자 DB에 한정하며 무거운 import/restore는 별도 CLI에서 수행한다. Vite는 개발·번들 빌드만 담당하고 운영은 Fastify 하나가 정적 파일과 /api를 같은 출처에서 제공한다. Next.js 및 배포형 인증/DB는 SSR, 공유, 호스팅이 필요해질 때 재검토한다.

| 경계 | 예정 경로 | 책임 |
| --- | --- | --- |
| 브라우저 | apps/web/src/features/ | 화면, 입력 검증, 저장 표시, 페이지 라우팅 |
| HTTP | apps/server/src/routes/ | 공식 JSON Schema 및 허용 요청 검증, 오류 직렬화, 정적 앱 |
| 도메인 | apps/server/src/domain/ | 상태·일정·통계의 유일한 계산, 트랜잭션 단위 서비스 |
| 저장 | apps/server/src/storage/ | 준비된 SQL, 마이그레이션, 로컬 blob 경로, 스냅샷 |
| 공용 | packages/contracts/src/ | DTO와 타입/런타임 스키마, 안정된 코드와 날짜 형식 |
| 이관/작업 | apps/server/src/cli/ | read-only 추출, dry-run, import, backup, restore |

매 기능에 가상 인터페이스나 별도 패키지를 만들 필요는 없다. 런타임 입력과 응답 타입은 단일 스키마 정의에서 파생한다. SQLite는 foreign_keys=ON, WAL, busy_timeout=5초에서 시작한다. 쓰기는 준비된 문과 짧은 트랜잭션을 사용한다. DB 부팅 전에 적용 migration checksum과 버전을 점검한다. 실패하면 버전을 올리지 않고 서버 시작을 중단한다. 초기 DB가 아니면 스키마 업그레이드 직전에 검증 가능한 스냅샷을 만든다.

## API 계약

기준 prefix /api/v1. 성공 단건은 {data}, 목록은 {data,nextCursor}, 오류는 {error:{code,message,fieldErrors?,requestId}}. 값 누락과 null을 구분한다. PATCH에서 누락 필드는 그대로, null은 nullable 값 지우기다. 수정마다 대상 revision이 필요한 경우 If-Match: "N"을 받으며, 누락은 428, 오래됐으면 409 REVISION_CONFLICT. 수정 전 내 입력을 복사한 채 최신값으로 새로고침할 수 있게 한다. API DB 객체와 TypeScript는 camelCase, DB 컬럼은 snake_case. date-only는 문자열, instant는 명시적인 offset의 ISO 8601을 받으며 응답은 UTC ISO로 통일한다. 모든 list 기본 크기 50, 최대 100, 커서는 불투명하며 정렬·필터가 바뀌면 초기화한다.

| 메서드·경로 (prefix 생략) | 입력 / 결과 |
| --- | --- |
| GET /health | 앱·스키마 버전과 DB 연결 상태. 파일 절대경로나 환경변수는 응답하지 않는다. |
| GET, POST /applications | 조회 q,status,region,role,archive,columns,cursor,limit. 생성 companyId 또는 companyName 중 하나, title?, postingUrl?. 기본 reviewing. 기존 회사의 이름을 바꾸지 않는다. POST 성공 시 기본 지원 체크리스트까지 원자적으로 생성한다. 결과 201. |
| GET, PATCH /applications/:id | 공고 본문과 company, stages, checklist, questions, submissions, outcome, derived summary. PATCH는 공고 metadata·의향·보관만 수정하며 실제 지원일은 별도 명령으로 남긴다. |
| GET /companies, PATCH /companies/:id | 회사명 검색·선택, 회사명과 로고 ID 편집. 여러 공고가 회사 변경 영향을 받을 때 UI에 표시한다. |
| PUT /applications/:id/submission-record | submittedOn 저장 또는 확인 후 정정. 수정 후 목록 상태를 재계산한다. |
| PUT /applications/:id/outcome | decision, decisionOn?, disposition, dispositionOn?, note?. 미지원 공고는 오류. If-Match는 공고 revision을 기준으로 하고 결과 저장과 함께 증가시킨다. |
| POST /applications/:id/stages, PATCH /applications/:id/stages/:stageId | POST kind와 선택적 일정·방식, PATCH 일정·방식·활동·결과·결과일·메모. 새 시도의 번호는 서버 부여. |
| POST /applications/:id/checklist, PATCH·DELETE /applications/:id/checklist/:itemId | 라벨·섹션·전형·완료 여부·position. 양방향으로 정렬할 수 있도록 화살표 액션도 지원한다. |
| POST /applications/:id/stages/:stageId/questions, PATCH·DELETE /applications/:id/stages/:stageId/questions/:questionId | 예상/실제, 질문, 답변, 복기, 순서. 공고·전형 ID 불일치는 404. |
| GET, POST /documents, PATCH /documents/:id | 문서 목록 및 버전 메타데이터, 문서 생성 및 이름·보관 편집. |
| POST /documents/:id/versions | multipart PDF 또는 JSON 외부 링크. 기존 버전의 byte/URL 수정 API 없음. |
| POST /applications/:id/submissions, DELETE /applications/:id/submissions/:versionId | 문서 버전과 공고를 연결/연결 해제. 같은 버전 재연결은 기존 결과 반환. |
| PUT, DELETE /companies/:id/logo | multipart 로고 등록 및 연결 해제. |
| GET /files/:id | 파일 다운로드. 내부 경로를 공개하지 않는다. |
| GET /calendar?weekStart=YYYY-MM-DD | 월요일부터 7일의 마감·전형 항목과 공고 ID. 일자별로 전체 반환한다. 화면에서 처음 3개와 더보기를 표시한다. |
| GET /deadlines | 지금 이후 활성 마감 최대 8개, 일정 오름차순. 기준 시각은 서버 테스트에서 주입한다. |
| GET /insights?submittedFrom=&submittedTo= | overall, stages, excludedMissingSubmittedOn. 각 집계는 passed, failed, decided, pending, excluded, rate를 반환한다. |

주요 오류는 400 INVALID_INPUT, 403 LOCAL_ORIGIN_REQUIRED, 404 NOT_FOUND, 409 REVISION_CONFLICT / INVALID_TRANSITION, 413 FILE_TOO_LARGE, 415 UNSUPPORTED_MEDIA, 503 DB_BUSY / STORAGE_UNAVAILABLE. 삭제 성공 204이며 PATCH·PUT·DELETE에는 대상 행 revision을 요구한다(공고 내 최종 결과, 연결 삭제는 공고 revision 사용). 수정 저장 경합에서 자동 재시도하지 않는다. 생성 POST의 중복은 폼의 단일 비행과 서버 생성 요청 키를 함께 사용한다. 저장 성공 후 화면 캐시를 무효화한다. 목록 읽기·필터 변경은 이전 요청을 취소하거나 최신 응답만 적용한다. 로컬 서버가 끊겨도 폼은 탭 안에 보존하고 다시 저장할 수 있게 한다. 로컬 스토리지에 면접 답변이나 제출 자료를 임시 기록하지 않는다.

## 로컬 경계·파일

- 운영 주소는 http://127.0.0.1:4310, 서버는 127.0.0.1에만 listen한다. 개발 Vite는 127.0.0.1:4311에 고정, API 프록시는 외부에 노출하지 않는다. 운영 Host를 정확히 허용 목록으로 검증한다. 개발은 테스트로 문서화한 Vite Host/Origin 전달 조합만 추가한다. 쓰기 요청은 정확한 Origin 및 앱이 붙인 요청 헤더를 검증하고 cross-site 요청이나 누락을 거부한다. 브라우저용 CORS나 인터넷 포트 개방을 두지 않는다. CLI는 HTTP 대신 도메인/저장 계층을 직접 사용한다.
- 기본 데이터 루트는 Mac의 ~/Library/Application Support/Next Role. CI·테스트는 NEXT_ROLE_DATA_DIR 절대경로의 임시 디렉터리를 사용한다. 대상을 소스 checkout 안에 만드는 동작은 거부한다. DB, files, backups, imports 디렉터리를 분리한다. 쓰기는 사용자 전용 권한으로 설정한다.
- PDF 용량 제한 25 MiB, 회사 이미지는 PNG/JPEG/WebP 1 MiB. 실제 형식 확인 후 생성한 난수 경로로 임시 파일에서 이동한다. SVG/HTML, 임의 파일 경로, 실행 파일, 인라인 HTML은 허용하지 않는다. PDF는 다운로드로 제공한다. 생성 시 SHA-256과 길이를 저장하고 실패 시 임시 파일을 정리한다. 중단된 쓰기가 남길 수 있는 고아 파일은 자동 삭제하지 않고 백업/진단 시 정리 후보로 보고한다.
- 외부 URL은 http(s)만 입력으로 받고 브라우저 밖에서 자동 요청하지 않는다. 예외는 이관 도구의 Notion 첨부 다운로드로, [이관 규칙](notion-migration.md)을 따른다. 접근 로그에 URL query, 파일명, 공고 제목, 질문, 답변, 본문, 인증값을 넣지 않는다. 통계/오류 수집 서비스를 넣지 않고 DB나 파일의 내장 암호화는 범위 밖이다.

## 백업과 복구

백업은 DB 스냅샷 및 해당 DB가 참조하는 불변 파일, schema/tool 버전과 checksum manifest를 한 폴더에 기록한다. SQLite 온라인 백업 API로 스냅샷을 먼저 만들고 참조 파일만 복사한 뒤 SHA-256과 foreign_key_check, integrity_check를 검증한다. 원본 DB의 live WAL 파일을 직접 복사하지 않는다. 검증이 끝난 임시 디렉터리만 최종 이름으로 rename한다. 실제 DB와 같은 디스크에만 있으면 기기 고장에는 복구할 수 없으므로 운영자가 다른 저장소에 복사할 수 있게 안내한다.

복구는 실행 중인 서버를 정상 종료한 뒤 단독 수행한다. 입력 manifest·스키마 호환성 검사 → 새 데이터 디렉터리에 복원 → 무결성 확인 → 현재 데이터를 보존용 이름으로 이동 → 복원본을 교체 → 재기동하여 대표 공고·제출 PDF·통계를 확인한다. swap 도중 장애 시 기존 데이터 보존 경로를 출력한다. 미래 버전이면 시작하지 않는다. 백업은 민감 데이터와 동일하게 저장하며 Git이나 공개 링크로 공유하지 않는다.

공식 참고. [Node 24 SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html), [Fastify 스키마 검증](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/), [Vite 서버 설정](https://vite.dev/config/server-options).
