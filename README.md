# Next Role

공고를 모으고, 지원할 때 제출한 자료와 면접 기록까지 이어서 관리하는 개인용 취업 대시보드. macOS에서 실행하는 Tauri 데스크톱 앱이다. React와 Oddmash UI로 화면을 만들고, Rust에서 로컬 SQLite와 파일을 관리한다. 설치본은 로컬 서버가 필요 없다. Notion은 최초 이관에만 사용한다.

현재 저장소는 **개발 착수용 기획과 명세**만 포함한다. Tauri 앱, 데이터베이스, 이관 도구는 아직 구현하지 않았다.

| 문서 | 여기서 결정하는 것 |
| --- | --- |
| [제품 명세](docs/product-spec.md) | 홈의 주간 일정, 공고 목록, 상세 체크리스트, 문서, 통계 UX |
| [데이터 모델](docs/data-model.md) | 날짜·상태·전형·제출본의 불변 조건과 지표 집계 |
| [기술 설계](docs/architecture.md) | Tauri·Rust·SQLite, Boundra 검사 경계, IPC, 백업과 복구 |
| [Notion 이관](docs/notion-migration.md) | 원본 필드 매핑, 누락 조사, 재실행, 전환 및 복구 |
| [구현 계획](docs/implementation-plan.md) | 첫 작업의 완료 조건, 전체 구현 순서, 검증과 출시 조건 |
| [AGENTS.md](AGENTS.md) | 개인 레포 작업 규칙과 Oddmash 참고 지침 |

처음 개발할 때는 [첫 번째 작업](docs/implementation-plan.md#nr-01-공고를-등록하고-다시-찾기)을 실행한다. 실제 공고나 이력서는 Git에 넣지 않는다.
