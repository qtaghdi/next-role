# Google 캘린더 연동

설정의 **캘린더 연동**에서 Next Role 로그인과 별개인 Google 계정에 동의한다. 계정 선택 화면에서 다른 계정을 연결할 수 있다. 계정 연결을 취소해도 기존 로그인과 기존 캘린더 연결은 유지된다. 같은 Google 계정으로 다시 동의하면 전용 캘린더를 재사용한다. iPhone **설정 → 앱 → 캘린더 → 캘린더 계정**에 동일한 Google 계정을 추가하고 기본 캘린더 앱의 목록에서 **Next Role**을 켠다. iCloud로 일정을 복사하거나 Apple 계정에 접근하지 않는다.

## 동작과 범위

- 오늘부터 126일 동안의 공고 마감과 전형 일정을 Next Role → Google 한 방향으로 반영한다. 마감 시각이 없는 공고는 종일 일정이다. 전형에 종료 시각이 없으면 시작 후 30분으로 표시한다.
- 기본 알림은 날짜만 있는 일정 전날 오전 9시, 시간이 있는 공고 마감 하루 전, 시간이 있는 전형 하루 전과 한 시간 전이다. 캘린더/OS 알림을 켜야 하며 Next Role이 직접 푸시를 보내지 않는다.
- 별도 전용 캘린더만 관리하고, 회사명·일정 이름·시간·알림과 기술적인 일치 확인 값만 보낸다. 이력서·질문·메모·장소·면접 링크는 보내지 않는다. 과거 일정과 사용자가 직접 넣은 일정은 변경하지 않는다.
- 계정을 바꾸거나 해제할 때 이전 계정의 오늘 이후 앱 생성 일정을 정리한다. Google 권한이 이미 철회되는 등 삭제에 실패하면 UI에서 별도 정리를 안내한다. 이전 캘린더 자체와 기존 Next Role 데이터는 삭제하지 않는다.
- 앱을 열거나 다시 활성화할 때, 일정에 영향을 주는 앱 저장 직후, **지금 동기화**를 눌렀을 때 반영한다. Google로 이미 보낸 일정의 알림은 앱을 닫아도 Google/OS가 처리한다. 별도 상시 워커는 없으므로 앱이 완전히 닫힌 동안 다른 경로에서 바꾼 데이터는 다시 열 때 반영한다. Google 쪽에서 수정한 값은 Next Role로 돌아오지 않는다.

## 운영 설정

1. Google Cloud에서 Calendar API와 웹 OAuth 클라이언트를 준비한다. 기존 Next Role 로그인 자격 증명과 분리한다. 허용 리디렉션은 배포 주소의 `/api/google-calendar` 하나를 정확히 등록한다. Google 권한은 계정 표시용 `openid email`과 전용 캘린더용 `calendar.app.created`만 쓴다.
2. 승인된 Supabase 프로젝트에 `20261214000000_calendar_connection.sql`을 적용한다. 일반 로그인 사용자는 Calendar 자격 증명과 OAuth 상태 테이블에 접근할 수 없다. 백업은 Calendar 자격 증명을 담지 않으므로 새 환경에서는 다시 연결한다.
3. Vercel Production에 다음 값을 설정한다. 공개 주소는 데스크톱 CSP에서 허용하는 `https://next-role-pi.vercel.app`을 사용한다. 다른 고정 도메인으로 이전하면 데스크톱 CSP도 함께 변경한다.

| 변수 | 값 |
| --- | --- |
| `VITE_CALENDAR_APP_ORIGIN`, `CALENDAR_APP_ORIGIN` | 동일한 고정 HTTPS 웹 주소 |
| `CALENDAR_GOOGLE_CLIENT_ID`, `CALENDAR_GOOGLE_CLIENT_SECRET` | 별도 Google 웹 OAuth 클라이언트 |
| `CALENDAR_SUPABASE_SERVICE_KEY` | 운영 프로젝트의 서버 전용 서비스 키 |
| `CALENDAR_TOKEN_KEY` | 안전한 저장소에서 관리하는 무작위 32바이트 키의 Base64 값 |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | 기존 앱과 동일한 공개 값 |

4. 웹과 Tauri를 같은 주소로 빌드한다. 운영 배포 전 승인된 테스트 계정 두 개로 연결·거절·계정 변경·해제·재연결과 일정 수정/취소를 확인한다. Apple Calendar에서 표시 여부와 실제 알림을 확인한다. 동의 화면이 Google 외부 앱의 Testing 상태라면 오프라인 토큰 수명 제약이 있을 수 있으므로 출시 설정에 맞게 확인한다.

OAuth에는 10분 만료, 일회용 state, 브라우저 쿠키와 PKCE를 사용한다. 오프라인 토큰은 서버에서만 소유자와 결합해 AES-256-GCM으로 암호화하고, 브라우저나 Tauri에 전달하지 않는다. 일정 RPC는 서비스 키가 아니라 기존 로그인 사용자의 세션으로 호출한다. 중복 동기화와 계정 교체는 소유자 단위의 만료 가능한 DB 잠금으로 직렬화한다.
