// Thi trực tiếp trên lớp: phòng chờ -> làm bài, xếp hạng tức thì -> vinh danh nhất, nhì, ba
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { ArrowLeft, Check, Crown, DoorOpen, Maximize, Play, RotateCcw, Trophy, Users, Volume2, VolumeX } from 'lucide-react'
import { rpc } from '../lib/api'
import { clock, examLink, fmtScore } from '../lib/util'
import { ask, Failed, Loading, toast, useBusy, useLoad } from '../components/ui'
import Fireworks from '../components/Fireworks'
import { isMuted, setMuted, sound, unlock } from '../lib/sound'

interface Member { id: string; name: string; class: string | null; online: boolean; attempt: string | null; answered: number; submitted_at: string | null; score: number | null; blur: number | null; forced: boolean | null
  /** lost: máy mất kết nối; out: đã ra khỏi phòng; ask: lúc xin vào lại; why: lý do; back: số lần đã được cho vào lại */
  lost?: boolean; out?: boolean; ask?: string | null; why?: string | null; back?: number | null
  /** deadline: hạn riêng; bonus: số giây đã bù; away: số giây ở ngoài tính đến lúc này */
  deadline?: string | null; bonus?: number | null; away?: number | null }
interface RoomData { id: number; state: 'lobby' | 'run' | 'done'; started_at: string | null; ends_at: string | null; server_now: string; members: Member[]; absent: string[]; exam: { id: number; title: string; code: string; duration_min: number; subject: string; questions: number } }

/** Lúc nộp, đã trừ phần được bù giờ để em gặp sự cố không bị thiệt khi xét bằng điểm */
const doneAt = (m: Member) => +new Date(m.submitted_at!) - (m.bonus ?? 0) * 1000
/** Cao điểm xếp trước; bằng điểm thì ai làm xong nhanh hơn xếp trước */
const rank = (m: Member[]) => m.filter((x) => x.submitted_at).sort((a, b) => Number(b.score) - Number(a.score) || doneAt(a) - doneAt(b))
const asking = (m: Member[]) => m.filter((x) => x.ask).sort((a, b) => +new Date(a.ask!) - +new Date(b.ask!))
const spent = (m: Member, r: RoomData) => clock(Math.max(0, doneAt(m) - +new Date(r.started_at!)) / 1000)

export default function Live() {
  const { id } = useParams(), nav = useNavigate(), [busy, run] = useBusy(), [mute, setMute] = useState(isMuted())
  const { data: d, error, reload } = useLoad<RoomData>(() => rpc('room_state', { p_room: Number(id) }), [id])
  const offset = useMemo(() => (d ? +new Date(d.server_now) - Date.now() : 0), [d])
  const live = !!d && d.state !== 'done'
  useEffect(() => {
    if (!live) return
    let t = 0, off = false
    const loop = async () => { await reload(); if (!off) t = window.setTimeout(loop, 1800) }
    t = window.setTimeout(loop, 1800)
    return () => { off = true; clearTimeout(t) }
  }, [live, reload])
  useEffect(() => { addEventListener('pointerdown', unlock); return () => removeEventListener('pointerdown', unlock) }, [])

  // So với lần cập nhật trước để biết ai vừa vào, ai vừa nộp
  const before = useRef<RoomData | null>(null), [fresh, setFresh] = useState<string[]>([]), [news, setNews] = useState('')
  const ran = useRef(false) // đã thấy lượt thi này đang chạy, tức là vừa thi xong chứ không phải mở xem lại
  if (d?.state === 'run') ran.current = true
  useEffect(() => {
    if (!d) return
    const p = before.current; before.current = d
    if (!p) return
    if (d.state === 'lobby' && d.members.length > p.members.length) sound.join()
    const had = new Set(p.members.filter((m) => m.ask).map((m) => m.id))
    if (d.state === 'run' && asking(d.members).some((m) => !had.has(m.id))) sound.ask()
    const old = new Set(p.members.filter((m) => m.submitted_at).map((m) => m.id)), top = rank(d.members), now = top.filter((m) => !old.has(m.id))
    if (d.state !== 'run' || !now.length) return
    setFresh(now.map((m) => m.id))
    if (now.includes(top[0]) && Number(top[0].score) > 0) { sound.leader(); setNews(`${top[0].name} đang dẫn đầu với ${fmtScore(top[0].score)} điểm`) }
    else { sound.submit(); setNews(now.length > 1 ? `${now.length} em vừa nộp bài` : `${now[0].name} nộp bài: ${fmtScore(now[0].score)} điểm`) }
  }, [d])

  if (!d) return <main className="center">{error ? <Failed error={error} retry={reload} /> : <Loading />}</main>
  const back = () => nav(`/de-thi/${d.exam.id}`), left = d.members.filter((m) => !m.submitted_at).length
  const start = () => run(async () => {
    unlock()
    if (d.absent.length && !await ask('Bắt đầu ngay?', `Còn ${d.absent.length} em trong lớp chưa vào phòng. Các em vẫn vào được sau, nhưng hết giờ cùng lúc với cả lớp.`, 'Bắt đầu')) return
    await rpc('start_room', { p_room: d.id }); sound.go(); await reload()
  })
  const end = () => run(async () => {
    unlock()
    const wait = asking(d.members).length
    if ((left || wait) && !await ask('Kết thúc bài thi?', (left ? `Còn ${left} em chưa nộp. Bài của các em sẽ được thu ngay với những câu đã lưu.` : '') + (wait ? `\nCó ${wait} em đang xin vào làm lại.` : ''), 'Thu bài và công bố', true)) return
    await rpc('end_room', { p_room: d.id }); await reload()
  })
  const reply = (ok: boolean, bonus: number, ids?: string[]) => run(async () => {
    const r = await rpc('answer_return', { p_room: d.id, p_ok: ok, p_ids: ids ?? null, p_bonus: ok ? bonus : 0 }); await reload()
    if (r.count) toast(ok ? `Đã cho ${r.count} em vào làm lại${bonus ? ', có bù giờ' : ''}` : 'Đã báo cho học sinh là chưa được vào lại')
  })
  const close = () => run(async () => {
    if (!await ask('Đóng phòng chờ?', 'Học sinh đang chờ sẽ không vào làm bài được. Đề thi trở về trạng thái như trước khi mở phòng.', 'Đóng phòng', true)) return
    await rpc('end_room', { p_room: d.id }); back()
  })
  return (
    <div className="room">
      <header className="room-bar">
        <button className="icon" onClick={back} title="Về trang đề thi" aria-label="Về trang đề thi"><ArrowLeft size={22} /></button>
        <div className="room-name"><strong>{d.exam.title}</strong><span>{d.exam.subject} · {d.exam.questions} câu · {d.exam.duration_min} phút{d.state === 'run' && <> · mã <b>{d.exam.code}</b></>}{error && ' · Mất kết nối, đang thử lại'}</span></div>
        <button className="icon" onClick={() => { unlock(); setMuted(!mute); setMute(!mute) }} title={mute ? 'Bật tiếng' : 'Tắt tiếng'} aria-label={mute ? 'Bật tiếng' : 'Tắt tiếng'}>{mute ? <VolumeX size={22} /> : <Volume2 size={22} />}</button>
        <button className="icon" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})} title="Toàn màn hình" aria-label="Toàn màn hình"><Maximize size={22} /></button>
        {d.state === 'lobby' && <button className="btn ghost" disabled={busy} onClick={close}>Đóng phòng</button>}
        {d.state === 'run' && left + asking(d.members).length > 0 && <button className="btn ghost" disabled={busy} onClick={end}>Kết thúc sớm</button>}
      </header>
      {d.state === 'lobby' ? <Lobby d={d} busy={busy} start={start} /> : d.state === 'run' ? <Race d={d} offset={offset} fresh={fresh} news={news} busy={busy} end={end} reply={reply} /> : <Honor d={d} show={ran.current ? 1 : 0} back={back} />}
    </div>
  )
}

function Lobby({ d, busy, start }: { d: RoomData; busy: boolean; start: () => void }) {
  const link = examLink(d.exam.code), [qr, setQr] = useState(''), n = d.members.length
  useEffect(() => { QRCode.toDataURL(link, { width: 900, margin: 1, errorCorrectionLevel: 'M' }).then(setQr) }, [link])
  return (
    <main className="lobby">
      <section className="lobby-qr">
        {qr && <img src={qr} alt={`Mã QR vào phòng ${d.exam.code}`} />}
        <span className="big-code">{d.exam.code}</span>
        <p>Quét mã bằng điện thoại, hoặc mở <b>{location.host + location.pathname}</b> rồi nhập mã trên.</p>
      </section>
      <section className="lobby-list">
        <div className="lobby-head"><p className="lobby-count" role="status"><b>{n}</b>{d.absent.length > 0 && <span>/{n + d.absent.length}</span>} em đã vào phòng</p>
          <button className="btn chalk big" disabled={busy || !n} onClick={start}><Play size={22} />Bắt đầu</button></div>
        {!n && <p className="lobby-wait"><Users size={30} />Đang chờ học sinh vào phòng…</p>}
        <ul className="names">{d.members.map((m) => <li key={m.id} className={m.online ? '' : 'away'}>{m.name}{m.class && <small>{m.class}</small>}{!m.online && <small>mất kết nối</small>}</li>)}</ul>
        {d.absent.length > 0 && <details><summary>{d.absent.length} em chưa vào</summary><p>{d.absent.join(', ')}</p></details>}
      </section>
    </main>
  )
}

const ROW = 58
function Race({ d, offset, fresh, news, busy, end, reply }: { d: RoomData; offset: number; fresh: string[]; news: string; busy: boolean; end: () => void; reply: (ok: boolean, bonus: number, ids?: string[]) => void }) {
  const secs = () => (+new Date(d.ends_at!) - Date.now() - offset) / 1000, [s, setS] = useState(secs), beat = useRef(99)
  useEffect(() => {
    const t = setInterval(() => { const x = secs(), w = Math.ceil(x); setS(x); if (w <= 10 && w > 0 && w < beat.current) { beat.current = w; sound.tick() } }, 250)
    return () => clearInterval(t)
  }, [d.ends_at, offset])
  const top = rank(d.members), doing = d.members.filter((m) => !m.submitted_at), asks = asking(d.members), [bonus, setBonus] = useState(-1)
  const own = (m: Member) => (m.deadline ? (+new Date(m.deadline) - Date.now() - offset) / 1000 : 0) // thời gian còn lại của riêng từng em
  const extra = s > 0 ? [] : doing.filter((m) => !m.ask && own(m) > 0), over = s <= 0, late = Math.max(0, ...extra.map(own))
  const place = new Map(top.map((m, i) => [m.id, i])) // vẽ theo thứ tự cố định rồi trượt tới hạng, nhờ vậy thấy được các em vượt nhau
  return (
    <main className="race">
      <section className="race-top">
        <div className={'race-clock' + (s <= 60 ? ' last' : '')} role="timer">{!over ? clock(Math.min(s, d.exam.duration_min * 60)) : late ? clock(late) : 'Hết giờ'}</div>
        <p className="race-count"><b>{top.length}</b>/{d.members.length} em đã nộp bài</p>
        <p className="race-news" role="status" key={over ? 'het' : news}>{!over ? news : extra.length ? `Hết giờ chung. Đang chờ ${extra.length} em làm nốt phần được bù giờ.` : asks.length ? 'Hết giờ chung. Thầy cô trả lời các em xin vào lại để công bố kết quả.' : 'Đang thu những bài cuối cùng…'}</p>
        {!doing.length && !asks.length && <button className="btn chalk big pulse" disabled={busy} onClick={end}><Trophy size={22} />Công bố kết quả</button>}
      </section>
      {asks.length > 0 && <section className="race-asks" role="alert">
        <div className="asks-head"><h2><DoorOpen size={24} />{asks.length} em xin vào làm lại</h2>
          <label className="asks-bonus">Bù giờ <select value={bonus} onChange={(e) => setBonus(+e.target.value)}><option value={-1}>đúng thời gian đã mất</option>{[1, 2, 3, 5, 10, 15].map((n) => <option key={n} value={n}>thêm {n} phút</option>)}<option value={0}>không bù</option></select></label>
          {asks.length > 1 && <button className="btn primary" disabled={busy} onClick={() => reply(true, bonus)}><Check size={18} />Cho tất cả vào lại</button>}</div>
        <ul>{asks.map((m) => <li key={m.id}><div><strong>{m.name}{m.class && <small>{m.class}</small>}</strong>
          <span>{m.why || 'Không ghi lý do'}{m.away != null && <> · đã mất <b>{clock(m.away)}</b></>} · đã làm {m.answered}/{d.exam.questions} câu{m.forced ? ` · bài bị thu do rời màn hình ${m.blur} lần` : m.blur ? ` · rời màn hình ${m.blur} lần` : ''}{m.back ? ` · đã được vào lại ${m.back} lần` : ''}</span></div>
          <button className="btn primary" disabled={busy} onClick={() => reply(true, bonus, [m.attempt!])}>Cho vào lại</button><button className="btn" disabled={busy} onClick={() => reply(false, 0, [m.attempt!])}>Không</button></li>)}</ul>
      </section>}
      <section className="race-board"><h2>Bảng xếp hạng</h2>
        {!top.length && <p className="lobby-wait">Em đầu tiên nộp bài sẽ hiện ở đây.</p>}
        <ol style={{ height: top.length * ROW }}>{[...top].sort((a, b) => (a.id < b.id ? -1 : 1)).map((m) => { const i = place.get(m.id)!; return (
          <li key={m.id} className={(i < 3 ? 'p' + (i + 1) : '') + (fresh.includes(m.id) ? ' fresh' : '')} style={{ transform: `translateY(${i * ROW}px)` }} aria-label={`Hạng ${i + 1}: ${m.name}, ${fmtScore(m.score)} điểm`}>
            <b className="no">{i === 0 ? <Crown size={20} /> : i + 1}</b><span className="who">{m.name}{m.class && <small>{m.class}</small>}</span><small className="spent">{spent(m, d)}</small><b className="pt">{fmtScore(m.score)}</b></li>) })}</ol>
      </section>
      <section className="race-doing"><h2>Đang làm bài <small>{doing.length} em</small></h2>
        <ul>{doing.map((m) => <li key={m.id} className={m.out || m.lost ? 'gone' : ''}><span>{m.name}{(m.out || m.lost) && <small className="state">{m.ask ? 'đang xin vào lại' : m.out ? 'đã thoát ra ngoài' : 'mất kết nối'}</small>}{!!m.back && <small>đã vào lại {m.back} lần{!!m.bonus && `, bù ${clock(m.bonus)}`}{over && !m.ask && own(m) > 0 && `, còn ${clock(own(m))}`}</small>}{!!m.blur && <small>rời màn hình {m.blur} lần</small>}</span><small>{m.attempt ? `${m.answered}/${d.exam.questions} câu` : 'đang mở đề'}</small><i style={{ transform: `scaleX(${m.answered / d.exam.questions})` }} /></li>)}</ul>
      </section>
    </main>
  )
}

const TITLE = ['Giải Nhất', 'Giải Nhì', 'Giải Ba']
/** show = 0: mở xem lại, hiện luôn kết quả; 1: vừa thi xong, công bố lần lượt từ giải ba */
function Honor({ d, show, back }: { d: RoomData; show: number; back: () => void }) {
  const all = rank(d.members), win = all.filter((m) => Number(m.score) > 0).slice(0, 3), n = win.length
  const [play, setPlay] = useState(show), [step, setStep] = useState(show ? 0 : 4), avg = all.reduce((s, m) => s + Number(m.score), 0) / (all.length || 1)
  useEffect(() => {
    if (!play || !n) return setStep(4)
    setStep(0)
    const at = (ms: number, f: () => void) => window.setTimeout(f, ms), t: number[] = []
    let ms = 700
    for (let i = n - 1; i >= 0; i--) { // hạng n lên trước, hạng nhất sau cùng
      const roll = i ? 1.6 : 2.8, k = i
      t.push(at(ms, () => sound.drum(roll))); ms += roll * 1000
      t.push(at(ms, () => { setStep(3 - k); if (k) sound.step(); else sound.fanfare() })); ms += 1100
    }
    t.push(at(ms + 900, () => setStep(4)))
    return () => t.forEach(clearTimeout)
  }, [play])
  const open = (i: number) => step >= 3 - i
  return (
    <main className="honor">
      {play > 0 && open(0) && n > 0 && <Fireworks key={play} />}
      <h1><Trophy size={34} />{n ? 'Vinh danh' : 'Kết quả'}</h1>
      {!all.length ? <p className="lobby-wait">Chưa có em nào làm bài trong lượt thi này.</p> : !n && <p className="lobby-wait">Lượt này chưa có em nào ghi điểm. Cả lớp cố gắng ở lần sau nhé!</p>}
      {n > 0 && <ol className="podium">{win.map((m, i) => (
        <li key={m.id} className={`p${i + 1}` + (open(i) ? ' up' : '')} aria-hidden={!open(i)}>
          <div className="champ">{i === 0 && <Crown className="crown" size={46} />}<strong>{m.name}</strong>{m.class && <small>Lớp {m.class}</small>}<b>{fmtScore(m.score)} điểm</b><small>nộp sau {spent(m, d)}</small></div>
          <div className="stand"><b>{i + 1}</b><span>{TITLE[i]}</span></div></li>))}</ol>}
      {step >= 4 && all.length > 0 && <section className="honor-all">
        <div className="honor-act"><p>{all.length} em dự thi · điểm trung bình <b>{fmtScore(avg)}</b></p>
          {n > 0 && <button className="btn chalk" onClick={() => { unlock(); setPlay((x) => x + 1) }}><RotateCcw size={18} />{play ? 'Vinh danh lại' : 'Trình chiếu vinh danh'}</button>}<button className="btn ghost" onClick={back}>Về trang đề thi</button></div>
        <ol>{all.map((m, i) => <li key={m.id} className={i < n ? `p${i + 1}` : ''}><b className="no">{i + 1}</b><span className="who">{m.name}{m.class && <small>{m.class}</small>}</span><small className="spent">{spent(m, d)}</small><b className="pt">{fmtScore(m.score)}</b></li>)}</ol>
        <p className="muted">Bằng điểm thì em nộp sớm hơn xếp trên. Thời gian được bù không tính vào.</p>
      </section>}
    </main>
  )
}
