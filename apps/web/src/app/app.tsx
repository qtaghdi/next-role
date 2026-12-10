import { Button } from '@oddmash/ui/button'
import { createClient } from '@supabase/supabase-js'
import { BriefcaseBusiness, ChartPie, Files, LayoutDashboard, LogOut, Moon, Settings, Sun } from 'lucide-react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useNavigate } from 'react-router'
import { ApplicationCreate, ApplicationDetails, ApplicationList } from '../features/applications/screens'
import type { ApplicationGateway } from '../features/applications/model'
import { createDemoGateway, createGateway, ownerAccess } from '../platform/gateway'
import { finishOAuth, gitHubMode, hasGitHubIdentity, startOAuth } from '../platform/oauth'
import type { LoginProvider } from '../platform/oauth'
import { WorkspaceDetails, WorkspaceList } from '../features/workspace/application'
import { Dashboard, InsightsPage } from '../features/workspace/dashboard'
import { DocumentsPage } from '../features/workspace/documents'
import { Icon } from '../features/workspace/presentation'
import { WorkspaceBackup } from '../features/workspace/backup'
import { desktop,desktopCallback,desktopStorage,openAuthUrl,watchDesktopCallback } from '../platform/desktop'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const config = {
  url: import.meta.env.VITE_SUPABASE_URL,
  key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
}
const flowStorage = desktop ? desktopStorage : sessionStorage
const github = gitHubMode(import.meta.env.VITE_GITHUB_AUTH_MODE)
const demo = import.meta.env.DEV && import.meta.env.MODE === 'demo'
const supabase = !demo && config.url && config.key
  ? createClient(config.url, config.key, { auth: { flowType: 'pkce', detectSessionInUrl: false, ...(desktop ? {storage:desktopStorage} : {}) } })
  : null

const primaryNavigation = [
  { to: '/', label: '홈', icon: LayoutDashboard },
  { to: '/applications', label: '공고', icon: BriefcaseBusiness },
  { to: '/documents', label: '제출 자료', icon: Files },
  { to: '/insights', label: '통계', icon: ChartPie },
]

const Shell = ({ banner, signOut, settings, workspace }: { banner?: string; signOut?: () => Promise<void>; settings?: boolean; workspace?: boolean }) => {
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const [signOutError, setSignOutError] = useState(false)
  useEffect(() => { document.documentElement.dataset.omTheme = dark ? 'dark' : 'light' }, [dark])
  const items = [...(workspace ? primaryNavigation : []), ...(settings ? [{ to:'/settings', label:'설정', icon:Settings }] : [])]
  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-7">
          <Link className="inline-flex items-center gap-2.5 font-semibold tracking-tight no-underline" to={workspace ? '/' : '/applications'}>
            <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-ink text-sm font-bold [color:var(--nr-inverse)]">N</span>
            Next Role
          </Link>
          <div className="flex items-center gap-2">
            <button type="button" className="nr-icon-button" aria-label="어두운 테마" aria-pressed={dark}
              title={dark ? '밝은 테마로 전환' : '어두운 테마로 전환'} onClick={() => setDark(!dark)}>
              <Icon icon={dark ? Sun : Moon} />
            </button>
            {signOut && <button type="button" className="nr-icon-button" aria-label="로그아웃" title="로그아웃"
              onClick={() => {
                setSignOutError(false)
                void signOut().catch(() => setSignOutError(true))
              }}><Icon icon={LogOut} /></button>}
          </div>
        </div>
        {items.length > 0 && <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:gap-4 sm:px-7" aria-label="주 메뉴">
          {items.map(({ to,label,icon }) => <NavLink key={to} to={to} end={to === '/'}
            className={({ isActive }) => `inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2 text-sm no-underline sm:gap-2 sm:px-3 ${isActive ? 'border-ink font-semibold text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            <Icon icon={icon} />{label}
          </NavLink>)}
        </nav>}
      </header>
      <main className="mx-auto max-w-6xl px-4 py-7 sm:px-7 sm:py-10">
        {banner && <p className="mb-5 text-sm text-muted">{banner}</p>}
        {signOutError && <p role="alert" className="mb-5">로그아웃에 실패했어요. 다시 시도하세요.</p>}
        <Outlet />
      </main>
    </>
  )
}

const ApplicationRoutes = ({ gateway, demoBanner, signOut, settings, workspace }: {
  gateway: ApplicationGateway; demoBanner?: string; signOut?: () => Promise<void>; settings?: ReactNode; workspace?: SupabaseClient
}) => (
  <Routes>
    <Route element={<Shell banner={demoBanner} signOut={signOut} settings={Boolean(settings)} workspace={Boolean(workspace)} />}>
      <Route path="/" element={workspace ? <Dashboard client={workspace} /> : <Navigate to="/applications" replace />} />
      <Route path="/applications" element={workspace ? <WorkspaceList client={workspace} /> : <ApplicationList gateway={gateway} />} />
      <Route path="/applications/new" element={<ApplicationCreate gateway={gateway} />} />
      <Route path="/applications/:id" element={workspace ? <WorkspaceDetails client={workspace} /> : <ApplicationDetails gateway={gateway} />} />
      {workspace && <Route path="/documents" element={<DocumentsPage client={workspace} />} />}
      {workspace && <Route path="/insights" element={<InsightsPage client={workspace} />} />}
      {settings && <Route path="/settings" element={settings} />}
      <Route path="*" element={<Navigate to="/applications" replace />} />
    </Route>
  </Routes>
)

const CenterMessage = ({ text }: { text: string }) => <main className="mx-auto max-w-lg px-5 py-12"><p role="status">{text}</p></main>

type LinkNotice = 'linked' | 'link-failed' | null

const AccountSettings = ({ client, session, notice }: { client: SupabaseClient; session: Session; notice: LinkNotice }) => {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const linked = notice === 'linked' || hasGitHubIdentity(session.user)
  return (
    <section className="space-y-5">
      <h1 className="text-3xl font-semibold">설정</h1>
      <section className="space-y-3" aria-labelledby="account-heading">
        <h2 id="account-heading" className="text-lg font-semibold">로그인 방법</h2>
        {linked ? (
          <p>{github === 'enabled' ? 'GitHub가 연결되어 있어요.' : 'GitHub 연결 완료. 로그인 화면에서는 아직 Google만 사용할 수 있어요.'}</p>
        ) : (
          <>
            <p>현재 계정에 GitHub를 추가해 같은 지원 기록을 열 수 있어요.</p>
            <Button disabled={pending} onClick={() => {
              setPending(true)
              setError(false)
              void startOAuth(client.auth, flowStorage, window.location.origin, {
                kind: 'link', ownerId: session.user.id,
              }, desktop ? desktopCallback : undefined).then(openAuthUrl).catch(() => {
                setError(true)
                setPending(false)
              })
            }}>{pending ? 'GitHub로 이동 중…' : 'GitHub 연결'}</Button>
          </>
        )}
        {notice === 'linked' && <p role="status">같은 Next Role 계정에 GitHub를 연결했어요.</p>}
        {(error || notice === 'link-failed') && <p role="alert">GitHub 연결을 완료하지 못했어요. 현재 계정에서 다시 시도하세요.</p>}
      </section>
    </section>
  )
}

const Authorized = ({ client, session, notice }: { client: SupabaseClient; session: Session; notice: LinkNotice }) => {
  const { isPending, isError, data, refetch } = useQuery({
    queryKey: ['owner-access', session.user.id], queryFn: () => ownerAccess(client),
  })
  if (isPending) return <CenterMessage text="계정 권한을 확인하는 중이에요." />
  if (isError) return <main className="mx-auto max-w-lg space-y-4 px-5 py-12">
    <p role="alert">계정 권한을 확인하지 못했어요.</p><Button onClick={() => void refetch()}>다시 시도</Button>
  </main>
  const signOut = async () => {
    const { error } = await client.auth.signOut({ scope: 'local' })
    if (error) throw error
  }
  if (!data) return <Routes><Route element={<Shell signOut={signOut} />}>
    <Route path="*" element={<p role="alert">이 계정에는 Next Role에 접근할 권한이 없어요.</p>} />
  </Route></Routes>
  return <ApplicationRoutes gateway={createGateway(client)} signOut={signOut} workspace={client}
    settings={<div className="space-y-8">{github !== 'off' ? <AccountSettings client={client} session={session} notice={notice} /> : <h1 className="text-3xl font-semibold">설정</h1>}<WorkspaceBackup client={client} /></div>} />
}

const SignedApp = ({ client }: { client: SupabaseClient }) => {
  const [session, setSession] = useState<Session | null>()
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
    const updateSession = (next: Session | null) => {
      if (!active) return
      const id = next?.user.id ?? null
      if (previousUser.current !== id) {
        queryClient.clear()
        previousUser.current = id
        setNotice(null)
      }
      setSession(next)
    }
    const { data: { subscription } } = client.auth.onAuthStateChange((_, next) => {
      if (!resolvingCallback) updateSession(next)
    })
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
    // BrowserRouter updates navigate after a navigation, but each OAuth return is handled once on initial mount.
  }, [client])

  if (session === undefined) return <CenterMessage text="로그인 상태를 확인하는 중이에요." />
  if (session) return <Authorized key={session.user.id} client={client} session={session} notice={notice} />
  const login = (provider: LoginProvider) => {
    setAuthPending(provider)
    setLoginError(false)
    void startOAuth(client.auth, flowStorage, window.location.origin, { kind: 'login', provider }, desktop ? desktopCallback : undefined)
      .then(openAuthUrl).catch(() => {
        setLoginError(true)
        setAuthPending(null)
      })
  }
  return (
    <main className="nr-panel mx-auto my-15 max-w-sm space-y-5 p-6 sm:my-24 sm:p-8">
      <h1 className="text-3xl font-semibold">Next Role</h1>
      <p>내 공고와 지원 기록을 한곳에서 확인하세요.</p>
      <div className="flex flex-wrap gap-3">
        <Button disabled={authPending !== null} onClick={() => login('google')}>{authPending === 'google' ? 'Google로 이동 중…' : 'Google로 계속하기'}</Button>
        {github === 'enabled' && <Button disabled={authPending !== null} onClick={() => login('github')}>
          {authPending === 'github' ? 'GitHub로 이동 중…' : 'GitHub로 계속하기'}
        </Button>}
      </div>
      {github === 'enabled' && <p className="text-sm opacity-80">처음이라면 Google로 로그인한 뒤 설정에서 GitHub를 연결하세요.</p>}
      {loginError && <p role="alert">로그인하지 못했어요. 다시 시도하세요.</p>}
    </main>
  )
}

export const App = () => (
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      {demo ? <ApplicationRoutes gateway={createDemoGateway()} demoBanner="합성 데이터 데모 · 실제 지원 기록을 입력하지 마세요." />
        : supabase ? <SignedApp client={supabase} /> : <CenterMessage text="Supabase 연결 설정이 필요해요." />}
    </BrowserRouter>
  </QueryClientProvider>
)
