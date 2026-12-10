# Next Role

공고, 지원 현황, 면접 기록과 제출 자료를 관리하는 개인용 취업 앱. Mac·Windows에서는 Tauri 앱을 기본으로 사용하고, 스마트폰과 브라우저에서는 같은 화면을 Vercel 웹앱으로 연다. React·Oddmash UI·Tailwind 화면과 Supabase의 공용 DB·인증·파일을 함께 사용한다. Notion은 한 번만 이관한다.

현재 저장소는 **개발 착수용 기획과 명세**만 포함한다. 앱 구현, Vercel 배포, Supabase 프로젝트 생성, 실제 Notion 이관은 아직 하지 않았다.

| 문서 | 여기서 결정하는 것 |
| --- | --- |
| [제품 명세](docs/product-spec.md) | 홈의 주간 일정, 공고 목록, 상세 체크리스트, 문서, 통계 UX |
| [데이터 모델](docs/data-model.md) | 날짜·상태·전형·제출본의 불변 조건과 지표 집계 |
| [기술 설계](docs/architecture.md) | 공유 웹 번들, Tauri 셸, Supabase Auth·DB·파일·권한 |
| [배포와 운영](docs/deployment-operations.md) | Vercel Hobby, Supabase Free 일시정지, 백업과 복구 |
| [Notion 이관](docs/notion-migration.md) | 원본 필드 매핑, 누락 조사, 재실행, 전환 및 복구 |
| [구현 계획](docs/implementation-plan.md) | 첫 작업의 완료 조건, 전체 구현 순서, 검증과 출시 조건 |
| [AGENTS.md](AGENTS.md) | 개인 레포 작업 규칙과 개발 지침 |

처음 개발할 때는 [첫 번째 작업](docs/implementation-plan.md#nr-01-공고를-등록하고-다시-찾기)을 실행한다. 실제 공고나 이력서는 Git에 넣지 않는다.
