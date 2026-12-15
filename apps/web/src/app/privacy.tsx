import { Link } from 'react-router'
import { PageTitle } from './page-title'

const privacyTitle = '개인정보 처리 안내'

export const PrivacyPage = () => <main className="mx-auto max-w-2xl space-y-6 px-5 py-12">
  <PageTitle title={privacyTitle} />
  <Link to="/" className="text-sm text-accent underline">Next Role 홈</Link>
  <h1 className="text-3xl font-semibold">{privacyTitle}</h1>
  <p>Next Role은 채용 공고, 지원 일정, 전형 기록과 제출 자료를 정리하는 개인용 앱입니다. 이 안내는 앱 로그인과 선택형 Google 캘린더 및 외부 AI 연결에서 사용하는 데이터를 설명합니다.</p>
  <section className="space-y-2">
    <h2 className="text-lg font-semibold">로그인과 지원 기록</h2>
    <p>로그인에는 Supabase 인증을 사용합니다. 로그인 서비스에서 받아 확인한 계정 식별 정보는 앱 소유자를 확인하는 데 사용합니다. 입력한 공고, 전형 기록, 메모와 첨부 파일은 Supabase에 저장되고 앱 소유자만 접근할 수 있습니다.</p>
    <p>새로고침할 때 일정을 바로 보여주기 위해 현재 달의 일정과 가까운 마감을 브라우저 탭에 임시로 저장합니다. 같은 계정으로 확인한 최근 30분 이내의 일정만 다시 표시하며, 로그아웃하거나 탭을 닫으면 임시 데이터가 삭제됩니다.</p>
  </section>
  <section className="space-y-2">
    <h2 className="text-lg font-semibold">Google 캘린더 연결</h2>
    <p>캘린더 연결은 선택 사항입니다. 연결한 Google 계정의 식별자와 이메일을 확인하고, 앱이 만든 Next Role 전용 캘린더의 일정만 관리합니다. Google에는 회사명, 일정 이름과 시간, 알림 및 동기화에 필요한 식별 정보를 전달합니다. 개인 캘린더의 일정, 면접 질문, 지원 메모와 첨부 자료는 이 연동으로 읽거나 보내지 않습니다.</p>
    <p>동기화용 토큰은 서버에서만 암호화해 보관합니다. Google에서 받은 데이터는 이 연동을 제공하는 데만 사용합니다.</p>
  </section>
  {import.meta.env.VITE_NEXT_ROLE_AI_ENABLED === 'true' && <section className="space-y-2">
    <h2 className="text-lg font-semibold">외부 AI 연결</h2>
    <p>계정 소유자가 허용하면 연결한 AI에 공고 요약과 마감·전형 일정이 전달됩니다. AI가 보낸 공고 초안은 7일 동안 검토할 수 있어요. 설정에서 연결을 해제하면 연결 정보, 접근 토큰과 초안을 삭제합니다.</p>
  </section>}
  <section className="space-y-2">
    <h2 className="text-lg font-semibold">연결 해제와 문의</h2>
    <p>설정에서 연결을 해제하면 연결 정보와 토큰을 삭제하고, 앱이 만든 오늘 이후의 Google 일정을 정리합니다. 권한이 이미 철회돼 정리에 실패한 경우 Google 캘린더에서 직접 확인할 수 있어요. 원래의 Next Role 지원 기록은 그대로 유지됩니다.</p>
    <p>보관 중인 데이터의 삭제나 개인정보 처리 문의는 Google OAuth 동의 화면에 표시되는 개발자 연락처를 이용하세요.</p>
  </section>
</main>
