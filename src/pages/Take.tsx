import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CloudOff, CloudUpload, Cloud, ListChecks } from 'lucide-react'
import { ApiError, rpc, type Answer, type Answers, type PaperQ } from '../lib/api'
import { clock } from '../lib/util'
import { AnswerSheet, isDone, Paper } from '../components/question'
import { ask, Failed, Loading, Modal, toast, toastError } from '../components/ui'
import { exitFull, Guard } from '../components/guard'

interface Attempt { id: string; title: string; subject: string; started_at: string; deadline: string; server_now: string; submitted: boolean; answers: Answers; blur_count: number; guard?: boolean; max_leaves?: number; questions: PaperQ[] }
/** Đề vừa nhận khi bấm "Bắt đầu", chuyển thẳng sang trang làm bài để khỏi tải lần hai */
export const handoff: { attempt: Attempt | null } = { attempt: null }
type Sync ='saved' | 'saving' | 'dirty' | 'offline'

const canon = (a: Answers) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
const key = (id: string) => `onluyen.bai.${id}`
/** Bản sao trên máy. Chỉ dùng thay bản máy chủ nếu máy chủ chưa đổi kể từ lần đồng bộ cuối (tránh ghi đè bài làm trên máy khác). */
function restore(id: string, server: Answers): Answers {
  try {
    const b = JSON.parse(localStorage.getItem(key(id)) ?? 'null')
    if (!b) return server
    return b.base === canon(server) ? b.answers : { ...b.answers, ...server }
  } catch { return server }
}

/** Số lần rời màn hình ghi trên máy, phòng khi trang bị tắt trước lúc kịp gửi đi */
const savedBlur = (id: string) => { try { return Number(JSON.parse(localStorage.getItem(key(id)) ?? 'null')?.blur) || 0 } catch { return 0 } }

export default function Take() {
  const { id = '' } = useParams()
  const [a, setA] = useState<Attempt | null>(null), [err, setErr] = useState(''), nav = useNavigate()
  const load = useCallback(async () => {
    setErr('')
    try {
      const given = handoff.attempt?.id === id ? handoff.attempt : null
      handoff.attempt = null
      const d = given ?? await rpc<Attempt>('get_attempt', { p_id: id }, { retries: 5 })
      if (d.submitted) { localStorage.removeItem(key(id)); return nav(`/ket-qua/${id}`, { replace: true }) }
      setA(d)
    } catch (e) { setErr((e as Error).message) }
  }, [id])
  useEffect(() => { load() }, [load])
  if (err) return <main className="center"><Failed error={err} retry={load} /></main>
  if (!a) return <main className="center"><Loading /></main>
  return <Room a={a} />
}

function Room({ a }: { a: Attempt }) {
  const nav = useNavigate()
  const first = useMemo(() => restore(a.id, a.answers), [a])
  const [answers, setAnswers] = useState<Answers>(first)
  const [flags, setFlags] = useState<Set<number>>(new Set())
  const [sync, setSync] = useState<Sync>('saved')
  const [ending, setEnding] = useState<'' | 'sending' | 'failed'>('')
  const [sheet, setSheet] = useState(false)
  // Thanh trên cao thấp tùy máy: báo chiều cao cho CSS để khi nhảy tới câu nào, đầu câu đó không bị che
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = bar.current!, o = new ResizeObserver(() => el.parentElement!.style.setProperty('--bar', el.offsetHeight + 'px'))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const offset = useMemo(() => +new Date(a.server_now) - Date.now(), [a]) // lệch giờ giữa máy học sinh và máy chủ
  const deadline = +new Date(a.deadline)

  const cur = useRef(first), base = useRef(canon(a.answers)), blur = useRef(Math.max(a.blur_count, savedBlur(a.id)))
  const dirty = useRef(false), flying = useRef(false), timer = useRef(0), ended = useRef(false)

  const guard = !!a.guard, max = a.max_leaves ?? 0
  const [leaves, setLeaves] = useState(blur.current), [cover, setCover] = useState(false)
  const keep = useCallback(() => {
    if (ended.current) return
    try { localStorage.setItem(key(a.id), JSON.stringify({ base: base.current, answers: cur.current, blur: blur.current })) } catch { /* bộ nhớ máy đầy */ }
  }, [a.id])

  const finish = useCallback(() => {
    ended.current = true; dirty.current = false; exitFull()
    localStorage.removeItem(key(a.id))
    nav(`/ket-qua/${a.id}`, { replace: true })
  }, [a.id])

  const push = useCallback(async () => {
    clearTimeout(timer.current); timer.current = 0
    if (flying.current || ended.current || !dirty.current) return
    flying.current = true; dirty.current = false; setSync('saving')
    const sent = cur.current
    let wait = 0
    try {
      const r = await rpc('save_answers', { p_id: a.id, p_answers: sent, p_blur: blur.current })
      if (r.submitted) return finish()
      base.current = canon(sent)
      keep()
      setSync(dirty.current ? 'dirty' : 'saved')
    } catch (e) {
      dirty.current = true; setSync('offline'); wait = 5000
      if (e instanceof ApiError && !e.offline) toastError(e)
    } finally { flying.current = false }
    if (dirty.current && !ended.current) schedule(wait)
  }, [a.id])
  // Gom thay đổi 3-6 giây rồi mới gửi, lệch ngẫu nhiên để 200 máy không gửi cùng một lúc
  const schedule = useCallback((extra = 0) => {
    if (!timer.current) timer.current = window.setTimeout(push, 3000 + Math.random() * 3000 + extra)
  }, [push])

  const change = useCallback((qid: number, v: Answer | null) => {
    if (ended.current) return
    const next = { ...cur.current }
    if (v == null) delete next[qid]; else next[qid] = v
    cur.current = next; dirty.current = true
    setAnswers(next); setSync((s) => (s === 'offline' ? s : 'dirty'))
    keep()
    schedule()
  }, [a.id, schedule])
  const flag = useCallback((qid: number) => setFlags((f) => { const n = new Set(f); n.has(qid) ? n.delete(qid) : n.add(qid); return n }), [])

  const submit = useCallback(async () => {
    ended.current = true; clearTimeout(timer.current); setEnding('sending')
    try {
      await rpc('submit_attempt', { p_id: a.id, p_answers: cur.current, p_blur: blur.current }, { retries: 6 })
      finish()
    } catch (e) { setEnding('failed'); toastError(e) }
  }, [a.id, finish])

  // Một lần rời màn hình: ghi lại, báo máy chủ; đủ số lần thì nộp luôn
  const leave = useCallback(() => {
    if (ended.current) return true
    blur.current++; setLeaves(blur.current); keep(); dirty.current = true
    if (guard && max > 0 && blur.current >= max) { submit(); return true }
    push()
    return false
  }, [submit, push])

  useEffect(() => {
    if (guard && max > 0 && blur.current >= max) { submit(); return } // đã quá số lần nhưng trang bị tắt trước khi nộp xong
    if (canon(first) !== base.current) { dirty.current = true; schedule() }
    const hide = () => { if (document.hidden && !guard) leave() } // có giám sát thì Guard lo
    const online = () => push()
    const unload = (e: BeforeUnloadEvent) => { if ((dirty.current || guard) && !ended.current) e.preventDefault() }
    document.addEventListener('visibilitychange', hide); addEventListener('online', online); addEventListener('beforeunload', unload)
    return () => {
      clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', hide); removeEventListener('online', online); removeEventListener('beforeunload', unload)
    }
  }, [])

  const done = a.questions.filter((q) => isDone(q, answers[q.id])).length, total = a.questions.length
  const confirm = async () => {
    const miss = total - done
    const body = (miss ? `Em còn ${miss} câu chưa trả lời xong.\n` : 'Em đã trả lời đủ các câu.\n') + (flags.size ? `Có ${flags.size} câu em đánh dấu xem lại.\n` : '') + 'Sau khi nộp, em không sửa được bài nữa.'
    if (await ask('Nộp bài?', body, 'Nộp bài', miss > 0)) submit()
  }
  const S = { saved: [Cloud, 'Đã lưu'], saving: [CloudUpload, 'Đang lưu'], dirty: [CloudUpload, 'Đang lưu'], offline: [CloudOff, 'Mất mạng, đã giữ bài trên máy'] } as const
  const [Icon, text] = S[sync]
  return (
    <div className={'take' + (guard ? ' guarded' : '') + (cover ? ' covered' : '')}>
      {guard && !ending && <Guard max={max} count={leaves} ended={() => ended.current} onLeave={leave} onCover={setCover} />}
      <header className="exam-bar" ref={bar}>
        <div className="exam-name"><strong>{a.title}</strong><span className={'sync ' + sync} role="status"><Icon size={15} />{text}</span></div>
        {guard && leaves > 0 && <span className="leaves">Rời màn hình {leaves}{max > 0 && `/${max}`} lần</span>}
        <Timer start={+new Date(a.started_at)} deadline={deadline} offset={offset} onEnd={submit} stop={!!ending} />
        <button className="btn chalk" onClick={confirm} disabled={!!ending}>Nộp bài</button>
        <button className="sheet-open" onClick={() => setSheet(true)}><ListChecks size={20} />Phiếu trả lời {done}/{total}</button>
        <div className="bar-progress" style={{ transform: `scaleX(${done / total})` }} />
      </header>
      <main className="exam-grid">
        <Paper questions={a.questions} answers={answers} onChange={change} flags={flags} onFlag={flag} />
        <aside className="sheet-side"><h2>Phiếu trả lời <small>{done}/{total} câu</small></h2><AnswerSheet questions={a.questions} answers={answers} flags={flags} /></aside>
      </main>
      {sheet && <Modal title={`Phiếu trả lời ${done}/${total}`} onClose={() => setSheet(false)}><AnswerSheet questions={a.questions} answers={answers} flags={flags} onJump={() => setSheet(false)} /></Modal>}
      {ending && <div className="ending" role="alertdialog" aria-label="Nộp bài"><div>
        {ending === 'sending' ? <><Loading /><h2>{guard && max > 0 && leaves >= max ? `Em đã rời màn hình ${leaves} lần, bài được thu` : 'Đang nộp bài'}</h2><p>Em giữ nguyên trang này trong giây lát.</p></> :
          <><h2>Chưa gửi được bài</h2><p>Bài làm vẫn được giữ trên máy. Hãy kiểm tra mạng rồi bấm gửi lại ngay.</p><button className="btn primary big" onClick={submit}>Gửi lại bài</button></>}
      </div></div>}
    </div>
  )
}

function Timer({ start, deadline, offset, onEnd, stop }: { start: number; deadline: number; offset: number; onEnd: () => void; stop: boolean }) {
  const left = () => (deadline - (Date.now() + offset)) / 1000
  const [s, setS] = useState(left)
  useEffect(() => {
    if (stop) return
    let end = 0, last = left()
    const t = setInterval(() => {
      const x = left(); setS(x)
      for (const m of [5, 1]) if (last > m * 60 && x <= m * 60 && x > 0) toast(`Còn ${m} phút. Em kiểm tra lại phiếu trả lời.`)
      last = x
      if (x <= 0) { clearInterval(t); end = window.setTimeout(onEnd, Math.random() * 4000) } // tản đều lượt nộp khi cả phòng hết giờ
    }, 500)
    return () => { clearInterval(t); clearTimeout(end) }
  }, [stop, onEnd])
  const part = Math.min(1, Math.max(0, (s * 1000) / Math.max(1, deadline - start))) // phần thời gian còn lại, vẽ thành vành đồng hồ
  return (
    <div className={'timer' + (s <= 60 ? ' last' : s <= 300 ? ' soon' : '')} role="timer" aria-label={`Thời gian còn lại ${clock(s)}`}>
      <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" /><circle className="rest" cx="18" cy="18" r="15" pathLength={100} strokeDasharray={`${part * 100} 100`} transform="rotate(-90 18 18)" /><path d="M18 10v8l5 3" /></svg>
      <div><small>Còn lại</small><b>{clock(s)}</b></div>
      <small className="until">Hết giờ lúc<br />{new Date(deadline).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</small>
    </div>
  )
}
