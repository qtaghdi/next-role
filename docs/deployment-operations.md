# 배포와 운영

GitHub PR에서는 웹 단위·통합·브라우저 테스트, 로컬 Supabase API 검증, macOS·Windows Tauri 컴파일 검사를 실행한다. `main`에 병합한 뒤에는 배포 입력을 확인할 수 있도록 잠금 파일 기반 설치와 웹 빌드만 다시 실행한다. 운영 배포나 마이그레이션은 이 검증 워크플로에서 실행하지 않는다.

## Vercel과 Supabase의 역할

Vercel Hobby에서 Vite 웹을 호스팅하고 캘린더와 외부 AI 연동용 서버 함수를 실행한다. 외부 AI의 마감 알림을 활성화한 배포는 Vercel Cron으로 한국 시간 오전 9시대에 하루 한 번 확인한다. 인증과 데이터, 파일은 Supabase Free에 둔다. 개인 채용 관리용 비상업적 서비스라는 범위에서 사용한다. 기본 vercel.app 주소를 사용하고 유료 도메인·유료 플랜은 자동으로 구입하거나 켜지 않는다.

| 설정 | 값 |
| --- | --- |
| Git | 개인 비공개 qtaghdi/next-role, 운영 브랜치 main, Vercel Hobby 소유자와 GitHub 연결 확인 |
| Vercel | Vite preset, 프로젝트 루트 apps/web, 출력 dist, 설치는 pnpm lockfile, 워크스페이스 빌드 스크립트 사용 |
| 웹 라우팅 | 앱 경로, /templates와 /templates/new, /settings 및 /auth/callback을 index.html로 처리, 정적 자산은 실제 파일로 응답. 직접 URL 접속과 리로드 확인 |
| 공개 환경 변수 | VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY. 앱 버전에 포함 가능한 공개 설정만 |
| 운영 로그인 | 고정 HTTPS origin + /auth/callback, 정확한 데스크톱 deep link. Vercel 임시 URL 와일드카드 금지 |
| 프리뷰 | 기본 mock 데이터 또는 사용 승인된 별도 테스트 프로젝트. 운영 토큰·데이터를 preview에 주지 않는다. |
| 설치본 | Mac·Windows 앱은 Vercel의 HTML 배포와 별개. 같은 리비전의 Tauri 로컬 번들을 OS별로 검증. iOS 네이티브 배포 없음. |

Hobby의 비공개 Git 저장소에는 배포 커밋 작성자와 Hobby 소유자 매핑 제약이 있다. 연결할 때 매핑을 확인하고, 프리뷰가 거부되더라도 다른 사람 계정을 쓰거나 레포를 공개/유료 전환하지 않는다. 공개로 접근 가능한 정적 HTML과 실제 데이터 접근 권한은 별개다. 데이터 방어는 Supabase Auth·RLS에 두고, noindex나 Vercel URL 비공개로 대체하지 않는다.

## 순서

1. 로컬 Supabase 및 합성 fixture에서 migration과 권한을 검증한다. CI는 실제 공고나 운영 Supabase를 사용하지 않는다.
2. 승인한 운영 프로젝트에서 SQL migration을 적용한다. 실행 전 대상 ref와 기존 schema version, 영향·복구 경로를 확인한다. 관리자 DB 접속은 배포 환경변수에 넣지 않는다.
3. 승인한 Vercel Hobby 설정으로 정적 번들을 배포하고 고정 HTTPS callback을 등록한다. 최초 로그인 후 운영자 UUID를 등록한다. 이후 소유자와 타 계정으로 긍정/부정 접근을 검증한다.
4. Mac과 Windows 설치본에서 같은 소유자·같은 공고, 앱 종료 상태에서 로그인 callback, 웹 새로고침 후 최신 상태를 확인한다. 아이폰 Safari에서 밀도와 로그인 세션을 확인한다.
5. 테스트 이관·복구 후에만 실제 Notion 이관을 실행한다. Vercel 이전 빌드로 롤백해도 DB 스키마는 되돌아가지 않는다. 호환되는 추가형 migration으로 순차 적용하고, 기존 릴리스와 호환되지 않는 변경은 백업과 복구 계획을 먼저 작성한다.

## GitHub 로그인 활성화

1. **enabled**가 기본값이며 Google과 GitHub 버튼이 같이 보인다. 버튼 표시와 실제 공급자 연결은 별개다. 첫 계정은 Google로 로그인하고 단일 소유자 UUID를 등록한다. 공개 빌드에 OAuth 비밀값이나 서비스 키를 넣지 않는다.
2. GitHub에 OAuth App을 준비하고, Authorization callback URL은 Supabase Auth가 표시하는 주소로 등록한다. Supabase에 provider를 설정하고 수동 Identity Linking을 활성화한다. 테스트·운영 OAuth 설정을 섞지 않는다. 연결하려는 GitHub가 이미 별도 Supabase 계정에 붙어 있다면 앱 기록을 합치거나 소유자를 교체하지 말고 연결 설정과 기존 계정을 먼저 확인한다.
3. Vercel 공개 설정 `VITE_GITHUB_AUTH_MODE=link`를 쓰면 준비 중 GitHub 로그인 버튼을 숨기고 설정에서 연결만 할 수 있다. 현재 소유자가 **설정 → GitHub 연결**을 진행한다. 복귀 후 Supabase Auth의 기존 사용자 UUID에 GitHub identity가 붙었는지 확인한다. 취소가 기존 Google 세션에 영향을 주지 않고, 연결 결과가 다른 UUID면 성공으로 처리되지 않는지 확인한다.
4. 같은 UUID가 확인되면 기본값을 유지한다. 연결 전 `link` 또는 `off`로 설정했다면 `VITE_GITHUB_AUTH_MODE=enabled`로 변경하거나 값을 제거한다. Google과 GitHub에서 각각 로그아웃 후 재로그인하고 기존 합성 공고를 확인한다. 타 사용자에게 차단이 유지되어야 한다. UI의 이 설정은 출시 상태만 제어하며, 데이터 권한은 기존 owner RLS가 결정한다.
5. 회귀가 있으면 `link` 또는 `off`로 되돌린다. 로그인 버튼을 숨기는 것과 GitHub provider의 서버 비활성화는 별개다. 운영 OAuth나 Vercel 설정은 승인된 환경에서만 바꾼다.

공식 참고. [Supabase GitHub OAuth](https://supabase.com/docs/guides/auth/social-login/auth-github), [Identity Linking](https://supabase.com/docs/guides/auth/auth-identity-linking).

## 비용과 일시정지

Supabase Free 공식 기준 DB 500 MB, 파일 1 GB이며 자동 DB 백업은 포함되지 않는다. 사용량은 파일을 중심으로 가끔 점검하고 무료 한도에 가까워지면 먼저 불필요한 파일 정리와 내보내기를 고려한다. 한도나 요금은 출시 시 다시 확인한다. 별도 요청 없이 유료 업그레이드하지 않는다.

무료 DB는 최근 7일간 활동이 부족하면 일시정지될 수 있다. 경고 메일이 오면 대시보드 확인 또는 정상 앱 사용으로 대응하며 인위적인 keepalive 작업을 넣지 않는다. 이미 중단된 경우 Supabase Dashboard의 Resume project를 사용한다. 문서 기준 복구 가능한 기간은 1년이며, 이 기능을 백업으로 간주하지 않는다. 한도 초과·일시정지·네트워크 장애에서 UI는 저장되지 않은 입력과 실제 저장된 기록을 구분하고, 재시도할 수 있게 한다.

## 백업과 복구

- 정기 및 이관 전, 운영자 환경에서 승인한 프로젝트의 앱 데이터만 논리 export한다. Supabase CLI db dump 또는 프로젝트의 제품 테이블을 대상으로 한 전용 export와 분리된 Storage 다운로드를 사용한다. pg_dump/CLI 덤프는 Storage의 실제 PDF 바이트를 포함하지 않는다.
- 잠깐 쓰기가 없는 시간을 정해 스키마/레코드 스냅샷과 확정된 immutable 객체의 목록을 캡처한다. manifest에 포맷, 스키마 버전, 대상 구분용 ID, export 시각, 테이블/파일 수, 객체 SHA-256과 길이를 넣는다. 스냅샷 이후의 신규 객체는 다음 백업에 포함한다. 실패한 객체가 있으면 완전한 백업으로 표시하지 않는다.
- 관리형 auth 스키마, 사용자 비밀번호, Google·GitHub OAuth secret, 세션 키를 복사하지 않는다. 암호화 백업은 사용자 로컬 또는 별도의 비공개 저장소에 보관한다. Git, Vercel 정적 파일, 공개 아티팩트·로그에는 백업과 실데이터를 올리지 않는다.
- 복원은 운영 DB에 바로 덮지 않는다. 별도 Supabase 프로젝트나 로컬 테스트 대상으로 SQL 스키마/migration과 잠긴 RLS를 먼저 설치하고, 소유자 UUID를 새 대상에서 재확인한 뒤 참조를 일관되게 매핑한다. 앱 레코드와 Storage 파일을 복구하고 소유자/타 계정 권한·표본 PDF 해시·통계 수를 대조한 뒤 운영 전환을 결정한다. 대상 ref와 manifest 불일치, 스키마 미지원, 누락 파일이면 중단한다.

공식 참고. [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite), [비공개 Git 연결](https://vercel.com/docs/deployments/troubleshoot-project-collaboration), [Supabase 요금](https://supabase.com/pricing), [프로젝트 일시정지](https://supabase.com/docs/guides/platform/free-project-pausing), [Supabase 백업](https://supabase.com/docs/guides/platform/backups).
