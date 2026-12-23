import { useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { Logo, useAuth } from '../App'
import { isDemo, rpc, type User } from '../lib/api'
import { Field } from '../components/ui'

const KEY = 'BDACBADCCABD'
export default function Login() {
  const { user, signIn } = useAuth(), loc = useLocation()
  const from = (loc.state as { from?: string } | null)?.from ?? '/'
  const [u, setU] = useState(''), [p, setP] = useState(''), [show, setShow] = useState(false)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  if (user) return <Navigate to={from} replace />
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      // Cả lớp đăng nhập cùng lúc: nếu máy chủ bận thì tự thử lại
      const r = await rpc<{ error?: string; token: string; user: User }>('login', { p_username: u, p_password: p }, { auth: false, retries: 4 })
      if (r.error) setErr(r.error); else signIn(r.token, r.user)
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <main className="login">
      <section className="login-form">
        <Logo />
        <form onSubmit={submit}>
          <h1>Đăng nhập</h1>
          <p>{from.startsWith('/thi/') ? `Đăng nhập tài khoản học sinh để vào bài kiểm tra ${from.slice(5)}.` : 'Dùng tài khoản do nhà trường cấp.'}</p>
          <Field label="Tên đăng nhập"><input name="username" value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus /></Field>
          <Field label="Mật khẩu">
            <span className="with-btn"><input name="password" type={show ? 'text' : 'password'} value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required />
              <button type="button" className="icon" onClick={() => setShow(!show)} aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></span>
          </Field>
          {err && <p className="error" role="alert">{err}</p>}
          <button className="btn primary big" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
          <small>Quên mật khẩu? Hãy nhờ giáo viên đặt lại.</small>
          {isDemo && <small className="demo">Bản chạy thử: admin / admin123, giaovien / giaovien123, hs01 / hocsinh123. Mã bài: TOAN26</small>}
        </form>
      </section>
      <section className="login-board" aria-hidden="true">
        <p>Luyện đúng dạng đề,<br />quen tay phiếu thi.</p>
        <div className="omr">{[...KEY].map((k, i) => <div key={i}><b>{i + 1}</b>{[...'ABCD'].map((c) => <i key={c} className={c === k ? 'on' : ''}>{c}</i>)}</div>)}</div>
      </section>
    </main>
  )
}
