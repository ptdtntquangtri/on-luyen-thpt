import { createContext, lazy, Suspense, useContext, useEffect, useState } from 'react'
import { HashRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { BookOpen, ClipboardList, GraduationCap, Grid3x3, Tags, KeyRound, LayoutDashboard, LogOut, Users as UsersIcon } from 'lucide-react'
import { configured, getToken, rpc, setOnExpired, setToken, type User } from './lib/api'
import { ROLES } from './lib/util'
import { Empty, Failed, Field, Loading, Modal, Overlays, toast, toastError, useBusy } from './components/ui'
import Login from './pages/Login'
import { StudentHome, ExamIntro } from './pages/Student'
import Take from './pages/Take'
import Result from './pages/Result'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Questions = lazy(() => import('./pages/Questions'))
const Topics = lazy(() => import('./pages/Topics'))
const Blueprints = lazy(() => import('./pages/Blueprints'))
const BlueprintEditor = lazy(() => import('./pages/Blueprints').then((m) => ({ default: m.BlueprintEditor })))
const Exams = lazy(() => import('./pages/Exams'))
const ExamEditor = lazy(() => import('./pages/ExamEditor'))
const PdfExam = lazy(() => import('./pages/PdfExam'))
const ExamDetail = lazy(() => import('./pages/ExamDetail'))
const Live = lazy(() => import('./pages/Live'))
const Users = lazy(() => import('./pages/Users'))
const Classes = lazy(() => import('./pages/Classes'))

const Ctx = createContext<{ user: User | null; signIn: (t: string, u: User) => void; signOut: () => void }>(null!)
export const useAuth = () => useContext(Ctx)

export const Logo = () => (
  <span className="logo"><svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="9" cy="9" r="5" /><circle className="f" cx="23" cy="9" r="6" /><circle className="f" cx="9" cy="23" r="6" /><circle cx="23" cy="23" r="5" /></svg>Ôn luyện THPT</span>
)

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [state, setState] = useState<'load' | 'ready' | string>('load')
  const boot = () => {
    if (!getToken()) return setState('ready')
    setState('load')
    rpc<User>('me', {}, { retries: 2 }).then((u) => { setUser(u); setState('ready') })
      .catch((e) => { if (e.offline) setState(e.message); else { setToken(null); setState('ready') } })
  }
  useEffect(() => {
    setOnExpired(() => {
      if (getToken()) toastError('Phiên đăng nhập đã hết hoặc tài khoản đã đăng nhập ở thiết bị khác.')
      setToken(null); setUser(null)
    })
    if (configured) boot()
  }, [])

  if (!configured) return <main className="center"><Empty title="Chưa kết nối cơ sở dữ liệu">
    Khai báo VITE_SUPABASE_URL và VITE_SUPABASE_KEY theo hướng dẫn trong README, hoặc chạy <code>npm run demo</code> để dùng thử.</Empty></main>
  if (state === 'load') return <main className="center"><Loading /></main>
  if (state !== 'ready') return <main className="center"><Failed error={state} retry={boot} /></main>

  const auth = {
    user,
    signIn: (t: string, u: User) => { setToken(t); setUser(u) },
    signOut: () => { rpc('logout').catch(() => {}); setToken(null); setUser(null) },
  }
  return (
    <Ctx.Provider value={auth}>
      <HashRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<Guard />}>
            {user?.role === 'student' ? <>
              <Route path="/bai/:id" element={<Take />} />
              <Route element={<StudentShell />}>
                <Route index element={<StudentHome />} />
                <Route path="/thi/:code" element={<ExamIntro />} />
                <Route path="/ket-qua/:id" element={<Result />} />
              </Route>
            </> : <><Route path="/truc-tiep/:id" element={<Suspense fallback={<main className="center"><Loading /></main>}><Live /></Suspense>} /><Route element={<StaffShell />}>
              <Route index element={<Dashboard />} />
              <Route path="/cau-hoi" element={<Questions />} />
              <Route path="/chu-de" element={<Topics />} />
              <Route path="/ma-tran" element={<Blueprints />} />
              <Route path="/ma-tran/moi" element={<BlueprintEditor />} />
              <Route path="/ma-tran/:id" element={<BlueprintEditor />} />
              <Route path="/de-thi" element={<Exams />} />
              <Route path="/de-thi/moi" element={<ExamEditor key="new" />} />
              <Route path="/de-thi/pdf" element={<PdfExam />} />
              <Route path="/de-thi/:id" element={<ExamDetail />} />
              <Route path="/de-thi/:id/sua" element={<ExamEditor />} />
              <Route path="/ket-qua/:id" element={<Result />} />
              <Route path="/tai-khoan" element={<Users />} />
              {user?.role === 'admin' && <Route path="/lop-mon" element={<Classes />} />}
              <Route path="/thi/:code" element={<Empty title="Trang làm bài dành cho học sinh">Hãy đăng nhập bằng tài khoản học sinh để vào làm bài.</Empty>} />
            </Route></>}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        {user?.must_change && <ChangePassword forced onDone={() => setUser({ ...user, must_change: false })} />}
      </HashRouter>
      <Overlays />
    </Ctx.Provider>
  )
}

/** Chưa đăng nhập thì chuyển tới trang đăng nhập và nhớ trang đích (ví dụ bài thi vừa quét mã QR) */
function Guard() {
  const { user } = useAuth(), loc = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  return <Outlet />
}

function AccountMenu() {
  const { user, signOut } = useAuth(), [pw, setPw] = useState(false), nav = useNavigate()
  return (
    <div className="account">
      <div><strong>{user!.full_name}</strong><small>{user!.class ? `Lớp ${user!.class}` : ROLES[user!.role]}</small></div>
      <button className="icon" title="Đổi mật khẩu" aria-label="Đổi mật khẩu" onClick={() => setPw(true)}><KeyRound size={18} /></button>
      <button className="icon" title="Đăng xuất" aria-label="Đăng xuất" onClick={() => { signOut(); nav('/login') }}><LogOut size={18} /></button>
      {pw && <ChangePassword onDone={() => setPw(false)} />}
    </div>
  )
}

function ChangePassword({ forced, onDone }: { forced?: boolean; onDone: () => void }) {
  const [f, setF] = useState({ old: '', a: '', b: '' }), [busy, run] = useBusy()
  const save = () => run(async () => {
    if (f.a !== f.b) throw new Error('Hai lần nhập mật khẩu mới không khớp.')
    await rpc('change_password', { p_old: f.old, p_new: f.a })
    toast('Đã đổi mật khẩu'); onDone()
  })
  return (
    <Modal small title="Đổi mật khẩu" onClose={() => (forced ? toastError('Hãy đổi mật khẩu được cấp trước khi tiếp tục.') : onDone())}
      footer={<button className="btn primary" form="pw" disabled={busy}>Lưu mật khẩu mới</button>}>
      <form id="pw" className="stack" onSubmit={(e) => { e.preventDefault(); save() }}>
        {forced && <p>Đây là lần đăng nhập đầu tiên. Hãy đặt mật khẩu riêng để bảo vệ đề thi và dữ liệu học sinh.</p>}
        <Field label="Mật khẩu hiện tại"><input type="password" autoComplete="current-password" required value={f.old} onChange={(e) => setF({ ...f, old: e.target.value })} /></Field>
        <Field label="Mật khẩu mới" hint="Từ 6 ký tự"><input type="password" autoComplete="new-password" minLength={6} required value={f.a} onChange={(e) => setF({ ...f, a: e.target.value })} /></Field>
        <Field label="Nhập lại mật khẩu mới"><input type="password" autoComplete="new-password" required value={f.b} onChange={(e) => setF({ ...f, b: e.target.value })} /></Field>
      </form>
    </Modal>
  )
}

function StudentShell() {
  return (
    <div className="student">
      <header className="topbar"><NavLink to="/"><Logo /></NavLink><AccountMenu /></header>
      <main className="wrap"><Outlet /></main>
    </div>
  )
}

function StaffShell() {
  const { user } = useAuth()
  const items = [
    ['/', 'Tổng quan', LayoutDashboard], ['/de-thi', 'Đề thi', ClipboardList], ['/ma-tran', 'Ma trận đề', Grid3x3], ['/cau-hoi', 'Ngân hàng câu hỏi', BookOpen], ['/chu-de', 'Chủ đề', Tags],
    ['/tai-khoan', user!.role === 'admin' ? 'Tài khoản' : 'Học sinh', UsersIcon],
    ...(user!.role === 'admin' ? [['/lop-mon', 'Lớp và môn học', GraduationCap] as const] : []),
  ] as const
  return (
    <div className="staff">
      <aside className="side">
        <NavLink to="/" className="brand"><Logo /></NavLink>
        <nav>{items.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'}><Icon size={19} /><span>{label}</span></NavLink>)}</nav>
        <AccountMenu />
      </aside>
      <main className="content"><Suspense fallback={<Loading />}><Outlet /></Suspense></main>
    </div>
  )
}
