import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, getMe, logout, setForbiddenHandler, setUnauthorizedHandler } from './api/client'
import type { CurrentUser } from './api/types'
import { AuthContext } from './auth'
import { HoldsProvider } from './components/HoldsProvider'
import { PRODUCT_NAME, Shell, type NavKey } from './components/Shell'
import { ErrorBox } from './components/ui'
import { AudienceEditPage } from './pages/audience/AudienceEditPage'
import { AudienceListPage } from './pages/audience/AudienceListPage'
import { AudienceVersionPage } from './pages/audience/AudienceVersionPage'
import { AudienceViewPage } from './pages/audience/AudienceViewPage'
import { CustomerPage } from './pages/CustomerPage'
import { CustomerSearchPage } from './pages/CustomerSearchPage'
import { EntryHoldsPage } from './pages/entry-holds/EntryHoldsPage'
import { EnrollmentBrowsePage } from './pages/EnrollmentBrowsePage'
import { FieldPropsPage } from './pages/fields/FieldPropsPage'
import { FieldsPage } from './pages/fields/FieldsPage'
import { ExportCreatePage } from './pages/exports/ExportCreatePage'
import { ExportPage } from './pages/exports/ExportPage'
import { ExportsPage } from './pages/exports/ExportsPage'
import { ForbiddenPage } from './pages/ForbiddenPage'
import { JourneyListPage } from './pages/JourneyListPage'
import { JourneyPage } from './pages/JourneyPage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PasswordPage } from './pages/PasswordPage'
import { SuppressionsPage } from './pages/suppressions/SuppressionsPage'
import { UploadPage } from './pages/suppressions/UploadPage'
import { TracePage } from './pages/TracePage'
import { NewDraftPage } from './canvas/NewDraftPage'
import { JourneyEditorPage } from './pages/JourneyEditorPage'
import { HistoryPage } from './pages/review/HistoryPage'
import { ReviewPage } from './pages/review/ReviewPage'
import { navigate, safeNext, useLocation } from './router'
import { consumeLoggedIn, markLoggedIn } from './sessionFlag'

type AuthState =
  | { status: 'checking' }
  | { status: 'in'; user: CurrentUser }
  | { status: 'out'; expired: boolean }
  | { status: 'error'; error: ApiError }

function currentNav(pathname: string): NavKey {
  if (pathname === '/' || pathname === '/enrollments' || pathname === '/journeys' || pathname.startsWith('/journeys/'))
    return 'journeys'
  if (pathname === '/entry-holds') return 'holds'
  if (pathname === '/customers' || pathname.startsWith('/customers/') || pathname.startsWith('/enrollments/'))
    return 'customers'
  if (pathname === '/audience' || pathname.startsWith('/audience/')) return 'audience'
  if (pathname === '/exports' || pathname.startsWith('/exports/')) return 'exports'
  if (pathname === '/suppressions' || pathname.startsWith('/suppressions/')) return 'suppressions'
  if (pathname === '/fields' || pathname.startsWith('/fields/')) return 'fields'
  return null
}

/** 頁面層級錯誤邊界：任何渲染例外都顯示錯誤狀態（外框仍在），換頁（key）後重置 */
class PageBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean }> {
  state = { failed: false }
  componentDidUpdate(prev: { resetKey: string }) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false })
  }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="msg error" role="alert">
        <p>
          <strong>這個頁面無法顯示。</strong>
        </p>
        <p>資料格式異常，請稍後再試或回到上一頁。</p>
        <p>
          <button className="btn secondary" type="button" onClick={() => window.location.reload()}>
            重新載入
          </button>
        </p>
      </div>
    )
  }
}

export function App() {
  const loc = useLocation()
  const [auth, setAuth] = useState<AuthState>({ status: 'checking' })
  const [attempt, setAttempt] = useState(0)
  // 資料請求 403 FORBIDDEN 時記下當下位置；離開該位置（任何導覽）即清除
  const [forbiddenAt, setForbiddenAt] = useState<string | null>(null)

  useEffect(() => {
    document.title = PRODUCT_NAME
  }, [])

  // 任何 API 回 401 UNAUTHENTICATED → 回登入（auth.md §3）
  useEffect(() => {
    setUnauthorizedHandler(() => {
      consumeLoggedIn()
      setAuth({ status: 'out', expired: true })
    })
    setForbiddenHandler(() => setForbiddenAt(window.location.pathname + window.location.search))
    const clear = () => setForbiddenAt(null)
    window.addEventListener('cdp:navigate', clear)
    window.addEventListener('popstate', clear)
    return () => {
      setUnauthorizedHandler(null)
      setForbiddenHandler(null)
      window.removeEventListener('cdp:navigate', clear)
      window.removeEventListener('popstate', clear)
    }
  }, [])

  // 是否已登入：GET /auth/me（cookie 為 HttpOnly，前端讀不到）
  useEffect(() => {
    let cancelled = false
    getMe().then(
      (me) => {
        if (cancelled) return
        markLoggedIn()
        setAuth({ status: 'in', user: me })
      },
      (e: unknown) => {
        if (cancelled) return
        if (e instanceof ApiError && e.status === 401) setAuth({ status: 'out', expired: consumeLoggedIn() })
        else setAuth({ status: 'error', error: e instanceof ApiError ? e : new ApiError(0, null, null) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [attempt])

  const { pathname, search } = loc
  useEffect(() => {
    if (auth.status === 'out' && pathname !== '/login') {
      navigate(`/login?next=${encodeURIComponent(pathname + search)}`, { replace: true })
    } else if (auth.status === 'in' && pathname === '/' && new URLSearchParams(search).has('q')) {
      // 舊軌跡查詢頁網址 /?q=… 導向「客戶」搜尋，保留 q
      const q = new URLSearchParams(search).get('q') ?? ''
      navigate(`/customers?q=${encodeURIComponent(q)}`, { replace: true })
    } else if (auth.status === 'in' && pathname === '/login') {
      navigate(safeNext(search), { replace: true })
    }
  }, [auth.status, pathname, search])

  const doLogout = useCallback(async () => {
    try {
      await logout()
    } catch {
      // 登出失敗也回登入頁；session 仍有效時下次進站會再被導回
    }
    consumeLoggedIn()
    setAuth({ status: 'out', expired: false })
    navigate('/login', { replace: true })
  }, [])

  const authInfo = useMemo(() => (auth.status === 'in' ? { user: auth.user, logout: doLogout } : null), [auth, doLogout])

  if (auth.status === 'checking') {
    return (
      <main className="app" role="status" aria-busy="true">
        <p className="muted">載入中…</p>
      </main>
    )
  }
  if (auth.status === 'error') {
    return (
      <main className="app">
        <ErrorBox
          title="無法確認登入狀態"
          error={auth.error}
          onRetry={() => {
            setAuth({ status: 'checking' })
            setAttempt((n) => n + 1)
          }}
        />
      </main>
    )
  }
  if (auth.status === 'out') {
    if (pathname !== '/login') return null
    return (
      <LoginPage
        expired={auth.expired}
        onLoggedIn={(me) => {
          markLoggedIn()
          setAuth({ status: 'in', user: me })
        }}
      />
    )
  }
  if (!authInfo || pathname === '/login') return null

  const trace = /^\/enrollments\/([^/]+)\/?$/.exec(pathname)
  const journey = /^\/journeys\/([^/]+)\/?$/.exec(pathname)
  const editor = /^\/journeys\/([^/]+)\/edit\/?$/.exec(pathname)
  const reviewRoute = /^\/journeys\/([^/]+)\/review\/?$/.exec(pathname)
  const historyRoute = /^\/journeys\/([^/]+)\/history\/?$/.exec(pathname)
  const customer = /^\/customers\/([^/]+)\/?$/.exec(pathname)
  const eventProps = /^\/fields\/events\/([^/]+)\/?$/.exec(pathname)
  const audienceVersion = /^\/audience\/([^/]+)\/versions\/(\d+)\/?$/.exec(pathname)
  const audienceEdit = /^\/audience\/([^/]+)\/edit\/?$/.exec(pathname)
  const audience = /^\/audience\/([^/]+)\/?$/.exec(pathname)
  const exportOne = /^\/exports\/([^/]+)\/?$/.exec(pathname)
  const exportCreate = /^\/audience\/([^/]+)\/export\/?$/.exec(pathname)
  const here = pathname + search
  let page
  if (forbiddenAt === here) page = <ForbiddenPage />
  else if (pathname === '/' && new URLSearchParams(search).has('q')) page = null
  else if (pathname === '/') page = <JourneyListPage loc={loc} />
  else if (pathname === '/journeys') page = <JourneyListPage loc={loc} />
  else if (pathname === '/entry-holds') page = <EntryHoldsPage loc={loc} />
  else if (pathname === '/journeys/new') page = <NewDraftPage />
  else if (reviewRoute) page = <ReviewPage id={decodeURIComponent(reviewRoute[1])} />
  else if (historyRoute) page = <HistoryPage id={decodeURIComponent(historyRoute[1])} />
  else if (editor) page = <JourneyEditorPage id={decodeURIComponent(editor[1])} />
  else if (journey) page = <JourneyPage id={decodeURIComponent(journey[1])} loc={loc} />
  else if (pathname === '/enrollments') page = <EnrollmentBrowsePage loc={loc} />
  else if (trace) page = <TracePage id={decodeURIComponent(trace[1])} />
  else if (pathname === '/customers') page = <CustomerSearchPage loc={loc} />
  else if (customer) page = <CustomerPage id={decodeURIComponent(customer[1])} />
  else if (pathname === '/audience') page = <AudienceListPage loc={loc} />
  else if (pathname === '/audience/new') page = <AudienceEditPage key="new" id={null} />
  else if (audienceVersion) page = <AudienceVersionPage key={here} id={decodeURIComponent(audienceVersion[1])} version={Number(audienceVersion[2])} />
  else if (audienceEdit) page = <AudienceEditPage key={audienceEdit[1]} id={decodeURIComponent(audienceEdit[1])} />
  else if (audience) page = <AudienceViewPage key={audience[1]} id={decodeURIComponent(audience[1])} />
  else if (exportCreate) page = <ExportCreatePage key={exportCreate[1]} id={decodeURIComponent(exportCreate[1])} />
  else if (pathname === '/exports') page = <ExportsPage loc={loc} />
  else if (exportOne) page = <ExportPage key={exportOne[1]} id={decodeURIComponent(exportOne[1])} />
  else if (pathname === '/suppressions') page = <SuppressionsPage loc={loc} />
  else if (pathname === '/suppressions/import') page = <UploadPage />
  else if (pathname === '/fields') page = <FieldsPage loc={loc} />
  else if (eventProps) page = <FieldPropsPage key={eventProps[1]} eventName={decodeURIComponent(eventProps[1])} loc={loc} />
  else if (pathname === '/account/password') page = <PasswordPage />
  else page = <NotFoundPage />

  return (
    <AuthContext.Provider value={authInfo}>
      <HoldsProvider pathname={pathname}>
        <Shell current={currentNav(pathname)} menuKey={here}>
          <PageBoundary resetKey={here}>{page}</PageBoundary>
        </Shell>
      </HoldsProvider>
    </AuthContext.Provider>
  )
}
