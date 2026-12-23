import { lazy, Suspense, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, Clock, QrCode } from 'lucide-react'
import { rpc } from '../lib/api'
import { fmtScore, fmtTime, QTYPES, SHOW, TYPES } from '../lib/util'
import { Empty, Failed, Loading, Modal, useBusy, useLoad } from '../components/ui'
import { useAuth } from '../App'
import { handoff } from './Take'

const Scanner = lazy(() => import('../components/Scanner'))

export function StudentHome() {
  const { user } = useAuth(), nav = useNavigate()
  const [code, setCode] = useState(''), [scan, setScan] = useState(false)
  const { data, error, reload } = useLoad(() => rpc('student_home', {}, { retries: 3 }), [])
  const open = (c: string) => nav('/thi/' + c.toUpperCase().replace(/[^A-Z0-9]/g, ''))
  const doing = data?.attempts.filter((a: any) => !a.submitted_at) ?? []
  const done = data?.attempts.filter((a: any) => a.submitted_at) ?? []
  return (
    <>
      <section className="enter">
        <div><h1>Chào {user!.full_name.split(' ').at(-1)}, em sẵn sàng chưa?</h1><p>Nhập mã bài kiểm tra thầy cô cung cấp, hoặc quét mã QR trên màn hình lớp.</p></div>
        <form onSubmit={(e) => { e.preventDefault(); if (/[A-Z0-9]/i.test(code)) open(code) }}>
          <input className="code-input" aria-label="Mã bài kiểm tra" placeholder="MÃ BÀI" value={code} maxLength={8} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button className="btn chalk big">Vào bài</button>
          <button type="button" className="btn ghost big" onClick={() => setScan(true)}><QrCode size={20} />Quét mã QR</button>
        </form>
      </section>
      {scan && <Modal small title="Quét mã QR" onClose={() => setScan(false)}><Suspense fallback={<Loading />}><Scanner onCode={open} /></Suspense></Modal>}
      {error && !data ? <Failed error={error} retry={reload} /> : !data ? <Loading /> : <>
        {doing.map((a: any) => (
          <Link key={a.id} className="resume" to={`/bai/${a.id}`}><Clock size={20} /><span><strong>Em đang làm dở: {a.title}</strong>Hết giờ lúc {fmtTime(a.deadline)}</span><b>Làm tiếp</b></Link>
        ))}
        {data.practice.length > 0 && <section>
          <h2>Bài luyện tập của lớp</h2>
          <ul className="list">{data.practice.map((e: any) => (
            <li key={e.code}><Link to={`/thi/${e.code}`}>
              <div><strong>{e.title}</strong><small>{e.subject} · {e.questions} câu · {e.duration_min} phút · đã làm {e.used}/{e.max_attempts} lượt</small></div><ArrowRight size={18} />
            </Link></li>))}</ul>
        </section>}
        <section>
          <h2>Bài đã làm</h2>
          {!done.length ? <Empty title="Em chưa nộp bài nào">Kết quả sẽ hiện ở đây sau khi em nộp bài đầu tiên.</Empty> :
            <ul className="list">{done.map((a: any) => (
              <li key={a.id}><Link to={`/ket-qua/${a.id}`}>
                <div><strong>{a.title}</strong><small>{a.subject} · lần {a.no} · nộp {fmtTime(a.submitted_at)}{a.can_review && ' · xem được lời giải'}</small></div>
                <b className="score">{a.score == null ? 'Chưa công bố' : fmtScore(a.score)}</b>
              </Link></li>))}</ul>}
        </section>
      </>}
    </>
  )
}

export function ExamIntro() {
  const { code = '' } = useParams(), nav = useNavigate(), [busy, run] = useBusy()
  const { data: e, error, reload } = useLoad(() => rpc('exam_info', { p_code: code }, { retries: 3 }), [code])
  if (error) return <Empty title={error}><button className="btn" onClick={reload}>Thử lại</button> <Link className="btn" to="/">Nhập mã khác</Link></Empty>
  if (!e) return <Loading />
  const now = new Date(e.server_now), left = Math.max(0, e.max_attempts - e.used)
  const block = e.open_attempt ? '' : e.status !== 'open' ? 'Bài kiểm tra đã đóng.' : e.opens_at && new Date(e.opens_at) > now ? `Bài mở lúc ${fmtTime(e.opens_at)}.`
    : e.closes_at && new Date(e.closes_at) <= now ? 'Bài kiểm tra đã hết hạn làm.' : !left ? 'Em đã dùng hết số lượt làm bài.' : ''
  const start = () => run(async () => {
    handoff.attempt = await rpc('start_attempt', { p_code: code }, { retries: 5 })
    nav(`/bai/${handoff.attempt!.id}`, { replace: true })
  })
  return (
    <article className="intro">
      <p className="muted">{e.subject} · {e.teacher}</p>
      <h1>{e.title}</h1>
      {e.description && <p className="pre">{e.description}</p>}
      <dl>
        <div><dt>Thời gian</dt><dd>{e.duration_min} phút</dd></div>
        <div><dt>Số câu</dt><dd>{Object.values(e.counts as Record<string, number>).reduce((a, b) => a + b, 0)}</dd></div>
        <div><dt>Lượt còn lại</dt><dd>{left}/{e.max_attempts}</dd></div>
        {e.closes_at && <div><dt>Hạn làm</dt><dd>{fmtTime(e.closes_at)}</dd></div>}
      </dl>
      <h2>Cấu trúc đề</h2>
      <ul className="plain">{QTYPES.filter((t) => e.counts[t]).map((t) => <li key={t}>{TYPES[t].part}: <b>{e.counts[t]} câu</b></li>)}</ul>
      <h2>Trước khi bắt đầu</h2>
      <ul className="plain">
        <li>Đồng hồ chạy ngay khi em bấm bắt đầu và không dừng lại khi thoát ra.</li>
        <li>Bài làm được lưu tự động. Nếu mất mạng hay tắt máy, em đăng nhập lại để làm tiếp.</li>
        <li>Hết giờ, hệ thống tự nộp bài. Số lần rời khỏi trang được báo cho thầy cô.</li>
        <li>Kết quả: {SHOW[e.show_result].toLowerCase()}.</li>
      </ul>
      {block ? <><p className="notice">{block}</p><button className="btn" onClick={reload}>Kiểm tra lại</button></>
        : <button className="btn primary big" disabled={busy} onClick={start}>{busy ? 'Đang mở đề…' : e.open_attempt ? 'Làm tiếp bài đang dở' : 'Bắt đầu làm bài'}</button>}
    </article>
  )
}
