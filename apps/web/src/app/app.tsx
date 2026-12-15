import { Button, IconButton } from '@oddmash/ui/button'
import { ToastProvider } from '@oddmash/ui/toast-provider'
import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js'
import { BriefcaseBusiness, ChartPie, Files, KeyRound, LayoutDashboard, LogOut, Moon, Settings, Sun } from 'lucide-react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createBrowserRouter, Link, NavLink, Navigate, Outlet, Route, RouterProvider, Routes, useNavigate } from 'react-router'
import { ApplicationCreate, ApplicationDetails, ApplicationList } from '../features/applications/screens'
import type { ApplicationGateway } from '../features/applications/model'
import { createDemoGateway, createGateway, ownerAccess } from '../platform/gateway'
import { finishOAuth, gitHubMode, hasGitHubIdentity, startOAuth } from '../platform/oauth'
import type { LoginProvider } from '../platform/oauth'
import { WorkspaceDetails, WorkspaceList } from '../features/workspace/application'
import { clearCalendarSnapshot } from '../features/workspace/data'
import { Dashboard } from '../features/workspace/dashboard'
import { InsightsPage } from '../features/workspace/insights'
import { AiAuthorize, aiEnabled, AiSettings } from '../features/workspace/ai-settings'
import { ImportApplications } from '../features/workspace/import-applications'
import { DocumentsPage } from '../features/workspace/documents'
import { WorkspacePreview } from '../features/workspace/preview'
import { LoadingRegion, LoadingRows, Placeholder } from '../features/workspace/loading'
import { StableButtonLabel } from '../features/workspace/controls'
import { Icon, PageHeading, SectionHeading } from '../features/workspace/presentation'
import { WorkspaceBackup } from '../features/workspace/backup'
import { CalendarSettings, useCalendarAutoSync } from '../features/workspace/calendar-settings'
import { desktop,desktopCallback,desktopStorage,openAuthUrl,watchDesktopCallback } from '../platform/desktop'
import { LeaveGuard, useLeaveGuard } from './leave-guard'
import { PageTitle } from './page-title'
import { PrivacyPage } from './privacy'

const TemplatesPage = lazy(() => import('../features/workspace/templates'))
const TemplateCreatePage = lazy(() => import('../features/workspace/templates').then(module => ({ default:module.TemplateCreatePage })))
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const config = {
  url: import.meta.env.VITE_SUPABASE_URL,
  key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
}
const flowStorage = desktop ? desktopStorage : sessionStorage
const github = gitHubMode(import.meta.env.VITE_GITHUB_AUTH_MODE)
const demo = import.meta.env.DEV && import.meta.env.MODE === 'demo'
const demoGateway = demo ? createDemoGateway() : null
const supabase = !demo && config.url && config.key
  ? createClient(config.url, config.key, { auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true, ...(desktop ? {storage:desktopStorage} : {}) } })
  : null

const primaryNavigation = [
  { to: '/', label: '홈', icon: LayoutDashboard },
  { to: '/applications', label: '공고', icon: BriefcaseBusiness },
  { to: '/documents', label: '제출 자료', icon: Files },
  { to: '/insights', label: '통계', icon: ChartPie },
]

const Shell = ({ banner, signOut, settings, workspace }: { banner?: string; signOut?: () => Promise<void>; settings?: boolean; workspace?: boolean }) => {
  const { requestLogout } = useLeaveGuard()
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const [signOutError, setSignOutError] = useState(false)
  useEffect(() => { document.documentElement.dataset.omTheme = dark ? 'dark' : 'light' }, [dark])
  const items = [...(workspace ? primaryNavigation : []), ...(settings ? [{ to:'/settings', label:'설정', icon:Settings }] : [])]
  return (
    <>
      <a className="nr-skip-link" href="#workspace-main">본문으로 건너뛰기</a>
      <header className="nr-header">
        <div className="nr-header-inner">
          <Link className="nr-brand" to={workspace ? '/' : '/applications'}>
            <span aria-hidden="true" className="nr-brand-mark" />
            Next Role
          </Link>
          {items.length > 0 && <nav className="nr-nav" aria-label="주 메뉴">
            {items.map(({ to,label,icon }) => <NavLink key={to} to={to} end={to === '/'} className="nr-nav-link">
              <Icon icon={icon} />{label}
            </NavLink>)}
          </nav>}
          <div className="nr-header-actions">
            <IconButton size="sm" className="nr-icon-button" aria-label="어두운 테마" aria-pressed={dark}
              title={dark ? '밝은 테마로 전환' : '어두운 테마로 전환'} onClick={() => setDark(!dark)}>
              <Icon icon={dark ? Sun : Moon} />
            </IconButton>
            {signOut && <IconButton size="sm" className="nr-icon-button" aria-label="로그아웃" title="로그아웃"
              onClick={() => {
                requestLogout(() => {
                  setSignOutError(false)
                  void signOut().catch(() => setSignOutError(true))
                })
              }}><Icon icon={LogOut} /></IconButton>}
          </div>
        </div>
      </header>
      <main id="workspace-main" className="nr-main" tabIndex={-1}>
        {banner && <p className="mb-5 text-sm text-muted">{banner}</p>}
        {signOutError && <p role="alert" className="mb-5">로그아웃에 실패했어요. 다시 시도하세요.</p>}
        <Outlet />
      </main>
    </>
  )
}

const ApplicationRoutes = ({ gateway, demoBanner, signOut, settings, workspace, ownerId }: {
  gateway: ApplicationGateway; demoBanner?: string; signOut?: () => Promise<void>; settings?: ReactNode; workspace?: SupabaseClient; ownerId?: string
}) => (
  <Routes>
    <Route element={<Shell banner={demoBanner} signOut={signOut} settings={Boolean(settings)} workspace={Boolean(workspace)} />}>
      <Route path="/" element={workspace && ownerId ? <Dashboard client={workspace} ownerId={ownerId} /> : <Navigate to="/applications" replace />} />
      <Route path="/applications" element={workspace ? <WorkspaceList client={workspace} /> : <ApplicationList gateway={gateway} />} />
      {workspace && <Route path="/applications/import" element={<ImportApplications client={workspace} />} />}
      <Route path="/applications/new" element={<ApplicationCreate gateway={gateway} />} />
      <Route path="/applications/:id" element={workspace ? <WorkspacePreview><WorkspaceDetails client={workspace} /></WorkspacePreview> : <ApplicationDetails gateway={gateway} />} />
      {workspace && <Route path="/documents/notion-import" element={<Navigate to="/templates" replace />} />}
      {workspace && <Route path="/templates" element={<Suspense fallback={<section className="nr-document-page"><PageHeading title="템플릿" /><LoadingRows label="템플릿을 불러오는 중이에요." /></section>}><TemplatesPage client={workspace} /></Suspense>} />}
      {workspace && <Route path="/templates/new" element={<Suspense fallback={<section className="nr-document-page"><PageHeading title="새 템플릿" /><LoadingRows label="작성 화면을 불러오는 중이에요." /></section>}><TemplateCreatePage client={workspace} /></Suspense>} />}
      {workspace && <Route path="/documents" element={<WorkspacePreview><DocumentsPage client={workspace} /></WorkspacePreview>} />}
      {workspace && <Route path="/insights" element={<InsightsPage client={workspace} />} />}
      {workspace && aiEnabled && !desktop && <Route path="/settings/ai/authorize" element={<AiAuthorize client={workspace} />} />}
      {settings && <Route path="/settings" element={settings} />}
      <Route path="*" element={<Navigate to="/applications" replace />} />
    </Route>
  </Routes>
)

const CenterMessage = ({ text }: { text: string }) => <main className="mx-auto max-w-lg px-5 py-12"><p role="status">{text}</p></main>

const WorkspaceLoading = ({ text }: { text: string }) => <>
  <header className="nr-header" aria-hidden="true">
    <div className="nr-header-inner"><span className="nr-brand"><span className="nr-brand-mark" />Next Role</span></div>
  </header>
  <main className="nr-main">
    <LoadingRegion label={text}>
      <div className="space-y-4">
        <Placeholder className="h-7 w-28" />
        <Placeholder className="h-9 w-72 max-w-full" />
        <Placeholder className="h-24 w-full" />
      </div>
    </LoadingRegion>
  </main>
</>

type LinkNotice = 'linked' | 'link-failed' | null

const AccountSettings = ({ client, session, notice }: { client: SupabaseClient; session: Session; notice: LinkNotice }) => {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const linked = notice === 'linked' || hasGitHubIdentity(session.user)
  return (
      <section className="nr-reading-section">
        <SectionHeading title="로그인 방법" icon={KeyRound} />
        {linked ? (
          <p className="text-sm text-muted">{github === 'enabled' ? 'GitHub가 연결되어 있어요.' : 'GitHub 연결 완료. 로그인 화면에서는 아직 Google만 사용할 수 있어요.'}</p>
        ) : (
          <>
            <p className="text-sm text-muted">현재 계정에 GitHub를 추가해 같은 지원 기록을 열 수 있어요.</p>
            <Button className="justify-self-start" variant="secondary" disabled={pending} onClick={() => {
              setPending(true)
              setError(false)
              void startOAuth(client.auth, flowStorage, window.location.origin, {
                kind: 'link', ownerId: session.user.id,
              }, desktop ? desktopCallback : undefined).then(openAuthUrl).catch(() => {
                setError(true)
                setPending(false)
              })
            }}><StableButtonLabel pending={pending} text="GitHub 연결" pendingText="GitHub로 이동 중…" /></Button>
          </>
        )}
        {notice === 'linked' && <p role="status">같은 Next Role 계정에 GitHub를 연결했어요.</p>}
        {(error || notice === 'link-failed') && <p role="alert">GitHub 연결을 완료하지 못했어요. 현재 계정에서 다시 시도하세요.</p>}
      </section>
  )
}

const CalendarSync = ({ client }: { client: SupabaseClient }) => {
  useCalendarAutoSync(client)
  return null
}

const Authorized = ({ client, session, notice }: { client: SupabaseClient; session: Session; notice: LinkNotice }) => {
  const { isPending, isError, data, refetch } = useQuery({
    queryKey: ['owner-access', session.user.id], queryFn: () => ownerAccess(client),
  })
  useEffect(() => { if (data === false) clearCalendarSnapshot() },[data])
  if (isPending) return <WorkspaceLoading text="계정 권한을 확인하는 중이에요." />
  if (isError && data === undefined) return <main className="mx-auto max-w-lg space-y-4 px-5 py-12">
    <PageTitle title="계정 확인" />
    <p role="alert">계정 권한을 확인하지 못했어요.</p><Button onClick={() => void refetch()}>다시 시도</Button>
  </main>
  const signOut = async () => {
    const { error } = await client.auth.signOut({ scope: 'local' })
    if (error) throw error
  }
  if (!data) return <Routes><Route element={<Shell signOut={signOut} />}>
    <Route path="*" element={<><PageTitle title="접근 권한 없음" /><p role="alert">이 계정에는 Next Role에 접근할 권한이 없어요.</p></>} />
  </Route></Routes>
  return <><CalendarSync client={client} /><ApplicationRoutes gateway={createGateway(client)} signOut={signOut} workspace={client} ownerId={session.user.id}
    settings={<section className="nr-document-page nr-workspace-page"><PageHeading title="설정" />{github !== 'off' && <AccountSettings client={client} session={session} notice={notice} />}<CalendarSettings client={client} />{aiEnabled && !desktop && <AiSettings client={client} />}<WorkspaceBackup client={client} /></section>} /></>
}

const LoginScreen = ({ title, heading, children }: { title: string; heading: string; children: ReactNode }) => (
  <main className="nr-login-screen">
    <PageTitle title={title} />
    <div className="nr-login-panel">
      <header className="nr-login-heading">
        <div className="nr-login-mark" aria-hidden="true"><span className="nr-brand-mark" /></div>
        <h1>{heading}</h1>
      </header>
      {children}
      <footer className="nr-login-footer">
        <Link to="/privacy">개인정보 처리 안내</Link>
      </footer>
    </div>
  </main>
)

const SignedApp = ({ client }: { client: SupabaseClient }) => {
  const [session, setSession] = useState<Session | null>()
  const [sessionUnavailable, setSessionUnavailable] = useState(false)
  const [sessionAttempt, setSessionAttempt] = useState(0)
  const [loginError, setLoginError] = useState(false)
  const [authPending, setAuthPending] = useState<LoginProvider | null>(null)
  const [notice, setNotice] = useState<LinkNotice>(null)
  const previousUser = useRef<string | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    let active = true
    const isCallback = !desktop && window.location.pathname === '/auth/callback'
    let resolvingCallback = isCallback
    let lastCallback: string | null = null
    let stopDesktop: (() => void) | undefined
    let authEvent = false
    const updateSession = (next: Session | null) => {
      if (!active) return
      const id = next?.user.id ?? null
      if (!id || (previousUser.current !== null && previousUser.current !== id)) clearCalendarSnapshot()
      if (previousUser.current !== id) {
        queryClient.clear()
        previousUser.current = id
        setNotice(null)
      }
      setSessionUnavailable(false)
      setSession(next)
    }
    const { data: { subscription } } = client.auth.onAuthStateChange((event, next) => {
      if (event === 'INITIAL_SESSION' || resolvingCallback) return
      authEvent = true
      updateSession(next)
    })
    if (!isCallback) {
      void client.auth.getSession().then(({data,error}) => {
        if (!active || authEvent || resolvingCallback) return
        if (isAuthRetryableFetchError(error)) setSessionUnavailable(true)
        else updateSession(data.session)
      }).catch(() => {
        if (active && !authEvent && !resolvingCallback) setSessionUnavailable(true)
      })
    }
    const handleCallback = (params: URLSearchParams) => {
      if (!active || params.toString()===lastCallback) return
      lastCallback = params.toString()
      resolvingCallback = true
      void finishOAuth(client.auth, flowStorage, params)
        .then(({ session: next, status, destination }) => {
          if (!active) return
          updateSession(next)
          setAuthPending(null)
          setLoginError(status === 'login-failed')
          setNotice(status === 'linked' || status === 'link-failed' ? status : null)
          void navigate(destination, { replace: true })
        }).catch(() => {
          if (!active) return
          updateSession(null)
          setAuthPending(null)
          setLoginError(true)
          void navigate('/applications', { replace: true })
        }).finally(() => { resolvingCallback = false })
    }
    if (isCallback) handleCallback(new URLSearchParams(window.location.search))
    if (desktop) void watchDesktopCallback(handleCallback).then((stop) => {
      if (active) stopDesktop = stop
      else stop()
    }).catch(() => { if (active) setLoginError(true) })
    return () => { active = false; subscription.unsubscribe(); stopDesktop?.() }
  }, [client,navigate,sessionAttempt])
  const retrySession = () => {
    setSessionUnavailable(false)
    setSessionAttempt(attempt => attempt + 1)
  }

  if (sessionUnavailable && session === undefined) return (
    <LoginScreen title="로그인 상태 확인" heading="로그인 상태 확인">
      <p role="alert" className="nr-login-error">연결을 확인한 뒤 다시 시도해 주세요.</p>
      <div className="nr-login-actions"><Button onClick={retrySession}>다시 시도</Button></div>
    </LoginScreen>
  )

  if (session === undefined) return <WorkspaceLoading text="로그인 상태를 확인하는 중이에요." />
  if (session) return <Authorized key={session.user.id} client={client} session={session} notice={notice} />
  const login = (provider: LoginProvider) => {
    setAuthPending(provider)
    setLoginError(false)
    const { pathname, search } = window.location
    const draftId = new URLSearchParams(search).get('draft')
    const destination = aiEnabled && !desktop
      ? pathname === '/settings/ai/authorize' && search ? pathname + search
        : pathname === '/applications/import' && draftId && /^[a-f0-9-]{36}$/i.test(draftId) ? pathname + '?draft=' + draftId
          : undefined
      : undefined
    void startOAuth(client.auth, flowStorage, window.location.origin, { kind: 'login', provider, destination }, desktop ? desktopCallback : undefined)
      .then(openAuthUrl).catch(() => {
        setLoginError(true)
        setAuthPending(null)
      })
  }
  return (
    <LoginScreen title="로그인" heading="Next Role">
      <p className="nr-login-description">공고, 지원 일정, 제출 자료를 한곳에서 관리하세요.</p>
      <div className="nr-login-actions">
        <Button disabled={authPending !== null} onClick={() => login('google')}>
          <StableButtonLabel pending={authPending === 'google'} text="Google로 계속하기" pendingText="Google로 이동 중…" />
        </Button>
        {github === 'enabled' && <Button variant="secondary" aria-describedby="nr-login-github-help"
          disabled={authPending !== null} onClick={() => login('github')}>
          <StableButtonLabel pending={authPending === 'github'} text="GitHub로 계속하기" pendingText="GitHub로 이동 중…" />
        </Button>}
      </div>
      {github === 'enabled' && <p id="nr-login-github-help" className="nr-login-help">
        처음이라면 Google로 로그인한 뒤 설정에서 GitHub를 연결하세요.
      </p>}
      <p aria-live="polite" className="nr-login-error">{loginError && '로그인하지 못했어요. 다시 시도하세요.'}</p>
    </LoginScreen>
  )
}

const router = createBrowserRouter([{ path:'/privacy', element:<PrivacyPage /> },{ path:'*', element:
  <LeaveGuard>
      {demoGateway ? <ApplicationRoutes gateway={demoGateway} demoBanner="합성 데이터 데모 · 실제 지원 기록을 입력하지 마세요." />
        : supabase ? <SignedApp client={supabase} /> : <CenterMessage text="Supabase 연결 설정이 필요해요." />}
  </LeaveGuard>,
}])

export const App = () => (
  <QueryClientProvider client={queryClient}>
    <ToastProvider dismissLabel="알림 닫기" maxVisible={2} overflow="replace-oldest">
      <RouterProvider router={router} />
    </ToastProvider>
  </QueryClientProvider>
)
