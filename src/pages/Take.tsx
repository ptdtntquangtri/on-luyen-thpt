import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CloudOff, CloudUpload, Cloud, DoorOpen, ListChecks, LogIn, LogOut } from 'lucide-react'
import { ApiError, rpc, type Answer, type Answers, type PaperQ } from '../lib/api'
import { clock } from '../lib/util'
import { AnswerSheet, isDone, Paper } from '../components/question'
import { ask, Failed, Loading, Modal, toast, toastError, useBusy } from '../components/ui'
import { exitFull, Guard } from '../components/guard'

interface Attempt { id: string; title: string; subject: string; started_at: string; deadline: string; server_now: string; submitted: boolean; answers: Answers; blur_count: number; guard?: boolean; max_leaves?: number; room?: boolean; back?: number; questions: PaperQ[] }
/** Đề vừa nhận khi bấm "Bắt đầu", chuyển thẳng sang trang làm bài để khỏi tải lần hai */
export const handoff: { attempt: Attempt | null } = { attempt: null }
type Sync = 'saved' | 'saving' | 'dirty' | 'offline'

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

/** Đang ở ngoài phòng thi trực tiếp: phải xin và được thầy cô cho phép mới vào lại */
interface Outside { title: string; deadline: string; server_now: string; forced?: boolean; asked?: boolean; denied?: boolean }
const newKey = () => Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 8)).join('-')

export default function Take() {
  const { id = '' } = useParams()
  const [a, setA] = useState<Attempt | null>(null), [out, setOut] = useState<Outside | null>(null), [err, setErr] = useState(''), nav = useNavigate()
  const page = useRef(newKey()) // khóa của lần mở trang này; tải lại trang là khóa khác, máy chủ biết em đã ra ngoài
  const enter = useCallback((full: boolean, retries = 0) => rpc('enter_attempt', { p_id: id, p_key: page.current, p_full: full, p_blur: savedBlur(id) }, { retries }), [id])
  const take = useCallback((d: any) => {
    if (d.out) { setA(null); setOut(d) }
    else if (d.submitted) { localStorage.removeItem(key(id)); nav(`/ket-qua/${id}`, { replace: true }) }
    else { setOut(null); setA(d) }
  }, [id])
  const load = useCallback(async () => {
    setErr('')
    try {
      const given = handoff.attempt?.id === id && handoff.attempt.questions ? handoff.attempt : null
      handoff.attempt = null
      if (!given) return take(await enter(true, 5))
      const d = given.room ? await enter(false, 5) : null
      take(d?.out || d?.submitted ? d : given)
    } catch (e) { setErr((e as Error).message) }
  }, [id])
  useEffect(() => { load() }, [load])
  const leave = useCallback((x: Outside) => { page.current = newKey(); setA(null); setOut(x) }, [])
  if (err) return <main className="center"><Failed error={err} retry={load} /></main>
  if (out) return <Out id={id} x={out} poll={async () => take(await enter(true))} />
  if (!a) return <main className="center"><Loading /></main>
  return <Room a={a} ping={() => enter(false)} onOut={leave} />
}

const WHY = ['Mất mạng', 'Mất điện, hết pin', 'Máy bị treo, tự tắt', 'Bấm nhầm, lỡ thoát ra']
function Out({ id, x, poll }: { id: string; x: Outside; poll: () => Promise<void> }) {
  const [why, setWhy] = useState(''), [off, setOff] = useState(false), [sent, setSent] = useState(false), [busy, run] = useBusy(), nav = useNavigate()
  const asked = sent || x.asked, fn = useRef(poll); fn.current = poll
  const [end] = useState(() => +new Date(x.deadline) - (+new Date(x.server_now) - Date.now())), [left, setLeft] = useState(() => (end - Date.now()) / 1000)
  useEffect(() => {
    exitFull()
    let t = 0, stop = false
    const loop = async () => {
      try { await fn.current(); if (!stop) setOff(false) } catch (e) { if (!stop) setOff(!!(e as ApiError).offline) }
      if (!stop) t = window.setTimeout(loop, 2000 + Math.random() * 1000)
    }
    loop()
    const c = setInterval(() => setLeft((end - Date.now()) / 1000), 500)
    return () => { stop = true; clearTimeout(t); clearInterval(c) }
  }, [])
  const send = () => run(async () => { await rpc('ask_return', { p_id: id, p_why: why }, { retries: 3 }); setSent(true); setTimeout(() => setSent(false), 6000) }) // sau đó theo trạng thái máy chủ
  return (
    <main className="center"><article className="intro waiting out">
      <DoorOpen size={44} />
      <h1>{x.forced ? 'Bài của em đã được thu' : 'Em đang ở ngoài phòng thi'}</h1>
      <p>{x.title} · {left > 0 ? <>còn lại <b>{clock(left)}</b></> : <b>đã hết giờ chung</b>}. Thầy cô có thể bù giờ khi cho em vào lại.</p>
      {off && <p className="notice" role="status">Mất mạng, đang kết nối lại. Bài đã làm vẫn được giữ.</p>}
      {asked ? <div className="wait-box" role="status"><Loading /><h2>Đã gửi yêu cầu</h2><p>Em chờ thầy cô cho phép. Bài sẽ tự mở lại, em không cần tải lại trang.</p></div> : <>
        {x.denied && <p className="notice" role="status">Thầy cô chưa cho vào lại. Em hãy trình bày trực tiếp với thầy cô, rồi xin lại nếu được đồng ý.</p>}
        <p>{x.forced ? 'Bài được thu vì rời màn hình quá số lần cho phép. Nếu do sự cố máy hoặc mạng, em có thể xin vào làm lại.' : 'Các câu đã làm vẫn còn. Muốn vào làm tiếp, em cần được thầy cô cho phép.'}</p>
        <fieldset className="why"><legend>Em ra ngoài vì sao?</legend>{WHY.map((w) => <label key={w} className="check"><input type="radio" name="why" checked={why === w} onChange={() => setWhy(w)} />{w}</label>)}</fieldset>
        <button className="btn primary big" disabled={busy || !why || off} onClick={send}><LogIn size={20} />Xin vào làm lại</button>
      </>}
      <button className="btn link" onClick={() => nav(x.forced ? `/ket-qua/${id}` : '/')}>{x.forced ? 'Xem bài đã thu' : 'Về trang chính'}</button>
    </article></main>
  )
}

function Room({ a, ping, onOut }: { a: Attempt; ping: () => Promise<any>; onOut: (x: Outside) => void }) {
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

  const cur = useRef(first), base = useRef(canon(a.answers)), blur = useRef(a.back ? a.blur_count : Math.max(a.blur_count, savedBlur(a.id))) // được cho vào lại thì đếm lại từ đầu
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

  // Thi trực tiếp: báo "vẫn ở trong phòng" đều đặn; máy chủ trả lời nếu bài đã bị thu hoặc em đã mở bài ở trang khác
  useEffect(() => {
    if (!a.room) return
    let t = 0, stop = false
    const beat = async () => {
      try {
        const d = await ping(); if (stop || ended.current) return
        if (d.submitted) return finish()
        if (d.out) { keep(); ended.current = true; return onOut(d) }
        if (!dirty.current && !flying.current) setSync('saved')
      } catch (e) { if (!stop && (e as ApiError).offline) setSync('offline') }
      if (!stop) t = window.setTimeout(beat, 8000 + Math.random() * 3000)
    }
    t = window.setTimeout(beat, 4000 + Math.random() * 4000)
    return () => { stop = true; clearTimeout(t) }
  }, [])
  const goOut = async () => {
    if (!await ask('Thoát ra khỏi phòng thi?', 'Chỉ dùng khi máy hoặc mạng gặp sự cố. Câu đã làm được giữ lại, nhưng em phải được thầy cô cho phép mới vào làm lại, thầy cô quyết định có bù giờ hay không.', 'Thoát ra', true) || ended.current) return
    keep(); ended.current = true; clearTimeout(timer.current)
    rpc('save_answers', { p_id: a.id, p_answers: cur.current, p_blur: blur.current }).catch(() => {}) // mất mạng thì bản trên máy vẫn còn
    onOut({ title: a.title, deadline: a.deadline, server_now: new Date(Date.now() + offset).toISOString() })
  }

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
        {a.room && <button className="go-out" onClick={goOut} disabled={!!ending}><LogOut size={18} />Thoát ra</button>}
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
