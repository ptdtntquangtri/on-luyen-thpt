import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { Copy, Download, Maximize, Pencil, Printer, RefreshCw, Trash2, Trophy } from 'lucide-react'
import { rpc } from '../lib/api'
import { clock, examLink, fmtScore, fmtTime, LEVELS, saveExcel, SHOW, STATUS, TYPES } from '../lib/util'
import { ask, Empty, Failed, Loading, PageHead, toast, toastError, useBusy, useLoad } from '../components/ui'
import { MathText, Paper } from '../components/question'
import { asKey } from './Questions'
import { unlock } from '../lib/sound'

const TABS = [['phat', 'Phát đề'], ['diem', 'Theo dõi và điểm'], ['phan-tich', 'Phân tích'], ['de', 'Nội dung đề']] as const

export default function ExamDetail() {
  const { id } = useParams(), nav = useNavigate(), [busy, run] = useBusy()
  const { data: e, error, reload } = useLoad(() => rpc('get_exam', { p_id: id }), [id])
  const [tab, setTab] = useState(() => sessionStorage.getItem('tab' + id) ?? 'phat')
  const go = (t: string) => { setTab(t); sessionStorage.setItem('tab' + id, t) }
  if (error) return <Failed error={error} retry={reload} />
  if (!e) return <Loading />
  const status = async (s: string) => {
    if (s === 'closed' && !await ask('Đóng bài kiểm tra?', 'Mọi bài đang làm sẽ được thu ngay với những câu đã lưu. Học sinh không vào làm được nữa.', 'Đóng và thu bài', true)) return
    run(async () => { await rpc('set_exam_status', { p_id: e.id, p_status: s }); toast(s === 'open' ? 'Đề đã mở, học sinh có thể vào làm' : 'Đã đóng đề và thu bài'); await reload() })
  }
  const copy = () => run(async () => { const r = await rpc('duplicate_exam', { p_id: e.id }); toast('Đã nhân bản đề'); nav(`/de-thi/${r.id}/sua`) })
  const del = async () => {
    if (await ask('Xóa đề thi?', e.has_attempts ? 'Toàn bộ bài làm và điểm của học sinh trong đề này sẽ mất vĩnh viễn. Hãy tải bảng điểm về trước nếu cần.' : 'Đề sẽ bị xóa. Câu hỏi vẫn còn trong ngân hàng.', 'Xóa đề', true))
      run(async () => { await rpc('delete_exam', { p_id: e.id }); toast('Đã xóa đề'); nav('/de-thi', { replace: true }) })
  }
  return (
    <>
      <PageHead title={e.title} sub={<><span className={'tag ' + e.status}>{STATUS[e.status]}</span> {e.subject} {e.grade} · {e.questions.length} câu · {e.duration_min} phút · {e.class_names.join(', ') || 'mọi lớp'}</>}>
        <button className="icon" title="Xóa đề" aria-label="Xóa đề" onClick={del}><Trash2 size={18} /></button>
        <button className="btn" disabled={busy} onClick={copy}><Copy size={17} />Nhân bản</button>
        <Link className="btn" to={`/de-thi/${e.id}/sua`}><Pencil size={17} />Sửa</Link>
        {e.status === 'open' ? <button className="btn danger" disabled={busy} onClick={() => status('closed')}>Đóng và thu bài</button>
          : <button className="btn primary" disabled={busy} onClick={() => status('open')}>{e.status === 'draft' ? 'Mở đề' : 'Mở lại'}</button>}
      </PageHead>
      <div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)}>{l}</button>)}</div>
      {tab === 'phat' && <><LiveCard e={e} /><Share e={e} /></>}
      {tab === 'diem' && <Results id={e.id} />}
      {tab === 'phan-tich' && <Stats id={e.id} />}
      {tab === 'de' && (e.questions.length ? <div className="narrow"><Paper questions={e.questions.map(asKey)} answers={{}} review /></div> : <Empty title="Đề chưa có câu hỏi" />)}
    </>
  )
}

/** Mở phòng thi trực tiếp, xem lại kết quả các lượt trước */
function LiveCard({ e }: { e: any }) {
  const nav = useNavigate(), [busy, run] = useBusy(), cur = e.rooms.find((r: any) => r.state !== 'done'), old = e.rooms.filter((r: any) => r.state === 'done' && r.n > 0)
  const open = () => { unlock(); run(async () => nav(`/truc-tiep/${cur ? cur.id : (await rpc('open_room', { p_exam: e.id })).id}`)) }
  return (
    <section className="live-card no-print">
      <Trophy size={34} />
      <div><h2>Thi trực tiếp trên lớp</h2><p>Học sinh quét mã vào phòng chờ, thầy/cô bấm bắt đầu cho cả lớp làm cùng lúc. Điểm hiện ngay trên màn hình, cuối giờ vinh danh nhất, nhì, ba.</p>
        {old.length > 0 && <p className="live-old">Xem lại: {old.slice(0, 5).map((r: any) => <Link key={r.id} to={`/truc-tiep/${r.id}`}>{fmtTime(r.opened_at)} ({r.n} em)</Link>)}</p>}</div>
      <button className="btn primary" disabled={busy || !e.questions.length} onClick={open}>{cur ? 'Vào phòng đang mở' : 'Mở phòng thi'}</button>
    </section>
  )
}

function Share({ e }: { e: any }) {
  const link = examLink(e.code), [qr, setQr] = useState('')
  useEffect(() => { QRCode.toDataURL(link, { width: 900, margin: 1, errorCorrectionLevel: 'M' }).then(setQr) }, [link])
  const local = /^(localhost|127\.)/.test(location.hostname)
  return (
    <>
      {e.status !== 'open' && <p className="notice">{e.status === 'draft' ? 'Đề đang là bản nháp. Bấm “Mở đề” để học sinh vào được bằng mã này.' : 'Đề đã đóng, học sinh không vào làm được.'}</p>}
      <section className="share" id="share">
        {qr && <img src={qr} alt={`Mã QR vào bài ${e.code}`} />}
        <div>
          <h2>{e.title}</h2><p>{e.subject} · {e.duration_min} phút</p>
          <span className="big-code">{e.code}</span>
          <ol><li>Quét mã QR bằng camera điện thoại, hoặc mở <b>{location.host + location.pathname}</b> và nhập mã trên.</li><li>Đăng nhập bằng tài khoản học sinh.</li><li>Đọc lời dặn rồi bấm “Bắt đầu làm bài”.</li></ol>
          <div className="actions no-print">
            <button className="btn chalk" onClick={() => document.getElementById('share')!.requestFullscreen().catch(toastError)}><Maximize size={17} />Trình chiếu</button>
            <button className="btn ghost" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Đã sao chép liên kết'), () => toastError('Trình duyệt không cho sao chép'))}><Copy size={17} />Sao chép liên kết</button>
            <button className="btn ghost" onClick={() => print()}><Printer size={17} />In</button>
          </div>
        </div>
      </section>
      {local && <p className="notice no-print">Địa chỉ localhost chỉ mở được trên máy này. Để điện thoại quét được, hãy mở trang bằng địa chỉ mạng (Network) hiện trong cửa sổ lệnh.</p>}
      <dl className="facts no-print">
        <div><dt>Mở từ</dt><dd>{e.opens_at ? fmtTime(e.opens_at) : 'Khi bấm Mở đề'}</dd></div><div><dt>Đóng lúc</dt><dd>{e.closes_at ? fmtTime(e.closes_at) : 'Khi bấm Đóng'}</dd></div>
        <div><dt>Lượt làm</dt><dd>{e.max_attempts}</dd></div><div><dt>Kết quả</dt><dd>{SHOW[e.show_result]}</dd></div>
        <div><dt>Giám sát màn hình</dt><dd>{!e.guard ? 'Tắt' : e.max_leaves ? `Thu bài ở lần rời thứ ${e.max_leaves}` : 'Chỉ ghi nhận'}</dd></div>
      </dl>
    </>
  )
}

function Results({ id }: { id: number }) {
  const { data: d, error, reload } = useLoad(() => rpc('exam_results', { p_id: id }), [id])
  const [cls, setCls] = useState(''), [now, setNow] = useState(Date.now())
  const live = d?.exam.status === 'open'
  useEffect(() => { if (!live) return; const t = setInterval(() => { if (!document.hidden) reload() }, 10000); return () => clearInterval(t) }, [live, reload])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const offset = useMemo(() => (d ? +new Date(d.server_now) - Date.now() : 0), [d])
  if (error && !d) return <Failed error={error} retry={reload} />
  if (!d) return <Loading />
  const all = d.rows as any[], classes = [...new Set([...all, ...d.absent].map((r: any) => r.class).filter(Boolean))].sort() as string[]
  const rows = all.filter((r) => !cls || r.class === cls), absent = (d.absent as any[]).filter((r) => !cls || r.class === cls)
  const done = rows.filter((r) => r.submitted_at), avg = done.length ? done.reduce((s, r) => s + Number(r.score), 0) / done.length : null
  const redo = async (r: any) => {
    if (!await ask('Cho làm lại?', `Bài lần ${r.no} của ${r.full_name} sẽ bị xóa để em có thêm lượt làm.`, 'Xóa bài này', true)) return
    try { await rpc('delete_attempt', { p_id: r.id }); toast('Đã xóa bài làm'); reload() } catch (e) { toastError(e) }
  }
  const reopen = async (r: any) => {
    if (!await ask('Mở lại bài?', `${r.full_name} được làm tiếp từ những câu đã lưu, số lần rời màn hình tính lại từ 0. Đồng hồ vẫn chạy theo giờ cũ.`, 'Mở lại bài')) return
    try { await rpc('reopen_attempt', { p_id: r.id }); toast('Đã mở lại. Học sinh về trang chính rồi bấm “Làm tiếp”.'); reload() } catch (e) { toastError(e) }
  }
  const excel = () => saveExcel(`Bang diem ${d.exam.code}.xlsx`, ['STT', 'Họ và tên', 'Tên đăng nhập', 'Lớp', 'Lần làm', 'Điểm', 'Bắt đầu', 'Nộp bài', 'Số câu đã trả lời', 'Số lần rời màn hình', 'Ghi chú'],
    [...rows.map((r, i) => [i + 1, r.full_name, r.username, r.class ?? '', r.no, r.score == null ? null : Number(r.score), fmtTime(r.started_at), r.submitted_at ? fmtTime(r.submitted_at) : '', r.answered, r.blur_count, r.forced ? 'Bị thu do rời màn hình' : r.submitted_at ? '' : 'Đang làm']),
      ...absent.map((r, i) => [rows.length + i + 1, r.full_name, r.username, r.class, null, null, '', '', null, null, 'Chưa làm'])]).catch(toastError)
  return (
    <>
      <div className="between">
        <p className="live"><b>{rows.length - done.length}</b> đang làm <b>{done.length}</b> đã nộp <b>{absent.length}</b> chưa vào <b>{fmtScore(avg)}</b> điểm trung bình</p>
        <div className="actions">
          {classes.length > 1 && <select aria-label="Lớp" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Mọi lớp</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>}
          <button className="icon" onClick={reload} aria-label="Tải lại" title={live ? 'Tự cập nhật mỗi 10 giây' : 'Tải lại'}><RefreshCw size={18} /></button>
          <button className="btn" onClick={excel}><Download size={17} />Tải Excel</button>
        </div>
      </div>
      {!rows.length ? <Empty title="Chưa có học sinh vào làm" /> : <div className="table panel"><table>
        <thead><tr><th>Học sinh</th><th>Lớp</th><th>Tiến độ</th><th className="num">Rời màn hình</th><th className="num">Điểm</th><th /></tr></thead>
        <tbody>{rows.map((r) => {
          const left = (+new Date(r.deadline) - now - offset) / 1000
          return <tr key={r.id}><td><strong>{r.full_name}</strong><small>{r.username}{r.no > 1 && ` · lần ${r.no}`}</small></td><td>{r.class}</td>
            <td>{r.submitted_at ? <>Nộp {fmtTime(r.submitted_at)}</> : <span className="doing"><progress max={d.exam.questions} value={r.answered} aria-label="Số câu đã làm" />{r.answered}/{d.exam.questions} câu, còn {clock(left)}</span>}</td>
            <td className={'num' + (r.forced || r.blur_count > 2 ? ' warn' : '')}>{r.blur_count}{r.forced && <small>bị thu bài</small>}</td><td className="num"><b>{fmtScore(r.score)}</b></td>
            <td className="row-actions">{r.forced && live && left > 0 && <button className="btn link" onClick={() => reopen(r)}>Mở lại bài</button>}{r.submitted_at && <Link className="btn link" to={`/ket-qua/${r.id}`}>Xem bài</Link>}<button className="btn link" onClick={() => redo(r)}>Cho làm lại</button></td></tr>
        })}</tbody></table></div>}
      {absent.length > 0 && <details className="panel"><summary>{absent.length} học sinh chưa vào làm</summary><p>{absent.map((r) => `${r.full_name} (${r.class})`).join(', ')}</p></details>}
    </>
  )
}

function Stats({ id }: { id: number }) {
  const [busy, run] = useBusy()
  const { data, error, reload } = useLoad(async () => {
    const [q, r] = await Promise.all([rpc<any[]>('exam_stats', { p_id: id }), rpc('exam_results', { p_id: id })])
    return { q, scores: (r.rows as any[]).filter((x) => x.submitted_at).map((x) => Number(x.score)) }
  }, [id])
  if (error) return <Failed error={error} retry={reload} />
  if (!data) return <Loading />
  const { q, scores } = data, n = scores.length
  if (!n) return <Empty title="Chưa có bài nộp để phân tích" />
  // Khoảng [0;1), [1;2), ... [9;10]
  const bins = Array.from({ length: 10 }, (_, i) => scores.filter((s) => Math.min(9, Math.floor(s)) === i).length), max = Math.max(...bins)
  const sorted = [...scores].sort((a, b) => a - b), med = (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2
  const num: Record<string, number> = {}
  const rows = q.map((x) => ({ ...x, no: (num[x.type] = (num[x.type] ?? 0) + 1), pct: Math.round(Number(x.avg) * 100) }))
  return (
    <>
      <section className="panel">
        <h2>Phổ điểm của {n} bài</h2>
        <p className="muted">Trung bình {fmtScore(scores.reduce((a, b) => a + b, 0) / n)}, trung vị {fmtScore(med)}, từ 5 điểm trở lên {Math.round((100 * scores.filter((s) => s >= 5).length) / n)}%</p>
        <div className="hist" role="img" aria-label={'Phổ điểm: ' + bins.map((b, i) => `${i} đến ${i + 1} điểm có ${b} bài`).join(', ')}>
          {bins.map((b, i) => <div key={i} tabIndex={0} data-tip={`Từ ${i} đến ${i < 9 ? 'dưới ' : ''}${i + 1} điểm: ${b} bài (${Math.round((100 * b) / n)}%)`}>
            <span>{b || ''}</span><i style={{ height: `${(b / max) * 150}px` }} /><small>{i}–{i + 1}</small></div>)}
        </div>
      </section>
      <section className="panel">
        <div className="between"><div><h2>Mức độ khó từng câu</h2><p className="muted">Tỉ lệ điểm đạt được trung bình. Câu dưới 40% nên chữa kỹ, hoặc xem lại đề và đáp án.</p></div>
          <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await rpc('regrade_exam', { p_id: id }); toast(`Đã chấm lại ${r.count} bài`); await reload() })}><RefreshCw size={17} />Chấm lại sau khi sửa đáp án</button></div>
        <div className="table"><table>
          <thead><tr><th>Câu</th><th>Nội dung</th><th>Tỉ lệ đạt</th><th className="num">Bỏ trống</th></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.id}><td className="nowrap">{TYPES[x.type as 'mcq'].short}, câu {x.no}</td><td className="clip"><MathText text={x.content} /><small>{LEVELS[x.level]}{x.topic && ` · ${x.topic}`}{x.lesson && ` · ${x.lesson}`}</small></td>
            <td><span className="doing"><progress max={100} value={x.pct} aria-label="Tỉ lệ đạt" /><b>{x.pct}%</b>{x.pct < 40 && <em className="mark wrong">Khó</em>}</span></td><td className="num">{x.blank}</td></tr>)}</tbody>
        </table></div>
      </section>
    </>
  )
}
