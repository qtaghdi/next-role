import { Button } from '@oddmash/ui/button'
import { createClient } from '@supabase/supabase-js'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from 'react-router'
import { ApplicationCreate, ApplicationDetails, ApplicationList } from '../features/applications/screens'
import type { ApplicationGateway } from '../features/applications/model'
import { createDemoGateway, createGateway, ownerAccess } from '../platform/gateway'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const config = {
  url: import.meta.env.VITE_SUPABASE_URL,
  key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
}
const demo = import.meta.env.DEV && import.meta.env.MODE === 'demo'
const supabase = !demo && config.url && config.key
  ? createClient(config.url, config.key, { auth: { flowType: 'pkce', detectSessionInUrl: false } })
  : null

const Shell = ({ banner, signOut }: { banner?: string; signOut?: () => Promise<void> }) => {
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const [signOutError, setSignOutError] = useState(false)
  useEffect(() => { document.documentElement.dataset.omTheme = dark ? 'dark' : 'light' }, [dark])
  return (
    <>
      <header className="border-b border-neutral-500/30">
        <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-5 py-3" aria-label="주 메뉴">
          <Link className="me-auto text-lg font-semibold no-underline" to="/applications">Next Role</Link>
          <Button aria-pressed={dark} onClick={() => setDark(!dark)}>어두운 테마</Button>
          {signOut && <Button onClick={() => {
            setSignOutError(false)
            void signOut().catch(() => setSignOutError(true))
          }}>로그아웃</Button>}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8">
        {banner && <p className="mb-5 text-sm opacity-80">{banner}</p>}
        {signOutError && <p role="alert" className="mb-5">로그아웃에 실패했어요. 다시 시도하세요.</p>}
        <Outlet />
      </main>
    </>
  )
}

const ApplicationRoutes = ({ gateway, demoBanner, signOut }: {
  gateway: ApplicationGateway; demoBanner?: string; signOut?: () => Promise<void>
}) => (
  <Routes>
    <Route element={<Shell banner={demoBanner} signOut={signOut} />}>
      <Route path="/" element={<Navigate to="/applications" replace />} />
      <Route path="/applications" element={<ApplicationList gateway={gateway} />} />
      <Route path="/applications/new" element={<ApplicationCreate gateway={gateway} />} />
      <Route path="/applications/:id" element={<ApplicationDetails gateway={gateway} />} />
      <Route path="*" element={<Navigate to="/applications" replace />} />
    </Route>
  </Routes>
)

const CenterMessage = ({ text }: { text: string }) => <main className="mx-auto max-w-lg px-5 py-12"><p role="status">{text}</p></main>

const Authorized = ({ client, session }: { client: SupabaseClient; session: Session }) => {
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
  return <ApplicationRoutes gateway={createGateway(client)} signOut={signOut} />
}

const SignedApp = ({ client }: { client: SupabaseClient }) => {
  const [session, setSession] = useState<Session | null>()
  const [loginError, setLoginError] = useState(false)
  const [authPending, setAuthPending] = useState(false)

  useEffect(() => {
    let active = true
    const isCallback = window.location.pathname === '/auth/callback'
    let resolvingCallback = isCallback
    const { data: { subscription } } = client.auth.onAuthStateChange((_, next) => {
      if (resolvingCallback) return
      if (!next) queryClient.clear()
      if (active) setSession(next)
    })
    if (isCallback) {
      const params = new URLSearchParams(window.location.search)
      const code = params.get('code')
      const callback = code && !params.has('error')
        ? client.auth.exchangeCodeForSession(code)
        : Promise.resolve(null)
      void callback.then((result) => {
        if (result?.error || !result?.data.session) throw new Error('OAuth callback failed')
        if (active) setSession(result.data.session)
      }).catch(() => {
        if (active) { setSession(null); setLoginError(true) }
      }).finally(() => {
        resolvingCallback = false
        if (active) window.history.replaceState(null, '', '/')
      })
    }
    return () => { active = false; subscription.unsubscribe() }
  }, [client])

  if (session === undefined) return <CenterMessage text="로그인 상태를 확인하는 중이에요." />
  if (session) return <Authorized key={session.user.id} client={client} session={session} />
  return (
    <main className="mx-auto max-w-lg space-y-5 px-5 py-12">
      <h1 className="text-3xl font-semibold">Next Role</h1>
      <p>내 공고와 지원 기록을 한곳에서 확인하세요.</p>
      <Button disabled={authPending} onClick={() => {
        setAuthPending(true)
        setLoginError(false)
        void client.auth.signInWithOAuth({
          provider: 'google', options: { redirectTo: `${window.location.origin}/auth/callback` },
        }).then(({ error }) => { if (error) throw error }).catch(() => {
          setLoginError(true)
          setAuthPending(false)
        })
      }}>Google로 로그인</Button>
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
