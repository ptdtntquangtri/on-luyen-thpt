import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, Dices, Plus, RefreshCw, X } from 'lucide-react'
import { rpc, type Catalog, type Question } from '../lib/api'
import { newItem, type Blueprint } from '../lib/matrix'
import { fmtScore, fromLocal, LEVELS, QTYPES, SHOW, toLocal, TYPES } from '../lib/util'
import { ask, Empty, Failed, Field, Loading, Modal, PageHead, Pager, toast, toastError, useBusy, useLoad } from '../components/ui'
import { MathText } from '../components/question'
import { Editor, Filters, useQuestionList } from './Questions'
import { useAuth } from '../App'

const NEW = { title: '', description: '', kind: 'test', subject_id: 0, grade: 12, duration_min: 50, opens_at: null, closes_at: null, shuffle_questions: true, shuffle_options: true,
  max_attempts: 1, show_result: 'review_after_close', guard: true, max_leaves: 3, pts_mcq: 0.25, pts_tf: 1, pts_short: 0.5, class_ids: [] as number[], questions: [] as Question[], has_attempts: false, status: 'draft' }

const drawAll = (b: Blueprint) => rpc<{ need: number; questions: Question[] }>('draw_questions', { p_subject: b.subject_id, p_grade: b.grade, p_items: b.items })

export default function ExamEditor() {
  const { id } = useParams(), nav = useNavigate(), [busy, run] = useBusy(), bpId = useSearchParams()[0].get('matran')
  const { data, error, reload } = useLoad(async () => {
    const [cat, exam, list] = await Promise.all([rpc<Catalog>('catalog'), id ? rpc('get_exam', { p_id: id }) : null, bpId ? rpc<Blueprint[]>('list_blueprints') : []])
    if (!bpId) return { cat, exam }
    // Tạo đề từ ma trận: lấy cài đặt của ma trận rồi bốc câu
    const bp = list.find((b) => b.id === +bpId)
    if (!bp) throw new Error('Không tìm thấy ma trận.')
    const { need, questions } = await drawAll(bp), { name, subject_id, grade, duration_min, pts_mcq, pts_tf, pts_short } = bp
    return { cat, bp, need, exam: { ...NEW, title: name, subject_id, grade, duration_min, pts_mcq, pts_tf, pts_short, questions } }
  }, [id, bpId])
  const [e, setE] = useState<typeof NEW | null>(null), [pick, setPick] = useState(false), [compose, setCompose] = useState(false)
  useEffect(() => { if (data) setE(data.exam ?? { ...NEW, subject_id: data.cat.subjects[0]?.id }) }, [data])
  if (error) return <Failed error={error} retry={reload} />
  if (!e || !data) return <Loading />
  const { cat } = data, set = (p: Partial<typeof NEW>) => setE({ ...e, ...p })
  const pts: Record<string, number> = { mcq: +e.pts_mcq, tf: +e.pts_tf, short: +e.pts_short }
  const total = e.questions.reduce((s, q) => s + pts[q.type], 0)
  const move = (q: Question, d: number) => {
    const same = e.questions.filter((x) => x.type === q.type), other = same[same.indexOf(q) + d]
    if (other) set({ questions: e.questions.map((x) => (x === q ? other : x === other ? q : x)) })
  }
  // Đổi một câu lấy câu khác cùng chủ đề, bài, dạng và mức độ
  const swap = (q: Question) => run(async () => {
    const item = newItem(q.topic_id, q.lesson_id ?? null); item.n[q.type][q.level - 1] = 1
    const { questions: [other] } = await rpc('draw_questions', { p_subject: e.subject_id, p_grade: e.grade, p_items: [item], p_exclude: e.questions.map((x) => x.id) })
    if (!other) throw new Error('Ngân hàng không còn câu nào khác cùng chủ đề, bài, dạng và mức độ.')
    setE((x) => ({ ...x!, questions: x!.questions.map((o) => (o.id === q.id ? other : o)) }))
  })
  const redraw = () => run(async () => {
    if (!await ask('Bốc lại cả đề?', 'Toàn bộ câu đang có trong đề sẽ được thay bằng các câu bốc mới theo ma trận.', 'Bốc lại')) return
    const r = await drawAll(data.bp!); setE((x) => ({ ...x!, questions: r.questions })); toast(`Đã bốc ${r.questions.length} câu`)
  })
  const preset = () => {
    const math = cat.subjects.find((s) => s.id === e.subject_id)?.name === 'Toán'
    set({ pts_mcq: 0.25, pts_tf: 1, pts_short: math ? 0.5 : 0.25, duration_min: math ? 90 : 50 })
    toast(`Đã đặt theo đề tốt nghiệp THPT: ${math ? '90 phút, trả lời ngắn 0,5 điểm' : '50 phút, trả lời ngắn 0,25 điểm'}`)
  }
  const save = () => run(async () => {
    const { questions, ...rest } = e
    const ordered = QTYPES.flatMap((t) => questions.filter((q) => q.type === t))
    // Đề đã có bài làm: gửi đúng thứ tự cũ, máy chủ không cho đổi danh sách câu
    const r = await rpc('save_exam', { p_data: { ...rest, question_ids: (e.has_attempts ? questions : ordered).map((q) => q.id) } })
    toast('Đã lưu đề thi'); nav(`/de-thi/${r.id}`, { replace: true })
  })
  return (
    <>
      <PageHead title={id ? 'Sửa đề thi' : 'Tạo đề thi'}><button className="btn" onClick={() => nav(-1)}>Hủy</button><button className="btn primary" disabled={busy} onClick={save}>Lưu đề thi</button></PageHead>
      <div className="exam-edit">
        <section className="panel stack">
          <h2>Thông tin</h2>
          <Field label="Tên đề thi"><input value={e.title} onChange={(x) => set({ title: x.target.value })} placeholder="Kiểm tra cuối học kỳ I" /></Field>
          <div className="grid2">
            <Field label="Môn"><select value={e.subject_id} onChange={(x) => set({ subject_id: +x.target.value })}>{cat.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Khối"><select value={e.grade} onChange={(x) => set({ grade: +x.target.value })}>{[10, 11, 12].map((g) => <option key={g}>{g}</option>)}</select></Field>
          </div>
          <Field label="Mục đích" hint={e.kind === 'test' ? 'Học sinh cần mã hoặc QR để vào.' : 'Hiện sẵn trên trang chính của học sinh các lớp được chọn.'}>
            <select value={e.kind} onChange={(x) => set({ kind: x.target.value, ...(x.target.value === 'practice' ? { max_attempts: 10, show_result: 'review', guard: false } : { max_attempts: 1, show_result: 'review_after_close', guard: true }) })}>
              <option value="test">Kiểm tra</option><option value="practice">Luyện tập</option></select></Field>
          <Field label="Lời dặn học sinh"><textarea rows={2} value={e.description} onChange={(x) => set({ description: x.target.value })} /></Field>
          <fieldset><legend>Lớp được làm {e.class_ids.length ? '' : '(chưa chọn: mọi học sinh có mã đều vào được)'}</legend>
            <div className="chips">{cat.classes.map((c) => <label key={c.id} className={'chip' + (e.class_ids.includes(c.id) ? ' on' : '')}><input type="checkbox" checked={e.class_ids.includes(c.id)}
              onChange={() => set({ class_ids: e.class_ids.includes(c.id) ? e.class_ids.filter((x) => x !== c.id) : [...e.class_ids, c.id] })} />{c.name}</label>)}
              {!cat.classes.length && <small>Chưa có lớp nào. Quản trị viên tạo lớp trong mục Lớp và môn học.</small>}</div></fieldset>
          <h2>Thời gian và lượt làm</h2>
          <div className="grid2">
            <Field label="Thời gian làm (phút)"><input type="number" min={1} max={300} value={e.duration_min} onChange={(x) => set({ duration_min: +x.target.value })} /></Field>
            <Field label="Số lượt làm tối đa"><input type="number" min={1} max={100} value={e.max_attempts} onChange={(x) => set({ max_attempts: +x.target.value })} /></Field>
            <Field label="Mở từ (không bắt buộc)"><input type="datetime-local" value={toLocal(e.opens_at)} onChange={(x) => set({ opens_at: fromLocal(x.target.value) as any })} /></Field>
            <Field label="Đóng lúc (không bắt buộc)"><input type="datetime-local" value={toLocal(e.closes_at)} onChange={(x) => set({ closes_at: fromLocal(x.target.value) as any })} /></Field>
          </div>
          <Field label="Sau khi nộp, học sinh xem được"><select value={e.show_result} onChange={(x) => set({ show_result: x.target.value })}>{Object.entries(SHOW).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <label className="check"><input type="checkbox" checked={e.shuffle_questions} onChange={(x) => set({ shuffle_questions: x.target.checked })} />Trộn thứ tự câu trong từng phần</label>
          <label className="check"><input type="checkbox" checked={e.shuffle_options} onChange={(x) => set({ shuffle_options: x.target.checked })} />Trộn thứ tự phương án và các ý</label>
          <h2>Chống gian lận</h2>
          <label className="check"><input type="checkbox" checked={e.guard} onChange={(x) => set({ guard: x.target.checked })} />Giám sát màn hình làm bài</label>
          {e.guard && <Field label="Khi học sinh rời màn hình" hint="Rời màn hình: chuyển tab, mở ứng dụng khác, khóa máy, thoát toàn màn hình hoặc tải lại trang. Bài bị thu nhầm có thể mở lại trong mục Theo dõi và điểm.">
            <select value={e.max_leaves} onChange={(x) => set({ max_leaves: +x.target.value })}>
              <option value={0}>Chỉ cảnh báo và ghi nhận</option>{[...new Set([1, 2, 3, 5, 10, e.max_leaves])].filter(Boolean).sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n === 1 ? 'Thu bài ngay lần đầu' : `Cảnh báo, đến lần thứ ${n} thì thu bài`}</option>)}</select></Field>}
          <h2>Điểm mỗi câu</h2>
          <div className="grid3">
            {([['pts_mcq', 'Nhiều phương án'], ['pts_tf', 'Đúng / Sai'], ['pts_short', 'Trả lời ngắn']] as const).map(([k, l]) =>
              <Field key={k} label={l}><input type="number" min={0.05} step={0.05} value={e[k]} onChange={(x) => set({ [k]: +x.target.value })} /></Field>)}
          </div>
          <button className="btn" onClick={preset}>Đặt theo đề tốt nghiệp THPT</button>
          <small>Câu Đúng/Sai: đúng 1, 2, 3, 4 ý được 10%, 25%, 50%, 100% điểm của câu.</small>
        </section>
        <section className="panel stack">
          <div className="between"><div><h2>Câu hỏi trong đề</h2>
            <p className="muted">{e.questions.length} câu, tổng {fmtScore(total)} điểm{e.questions.length > 0 && Math.abs(total - 10) > 0.001 && '. Kết quả tự quy về thang 10'}</p></div>
            {!e.has_attempts && <div className="actions"><button className="btn" onClick={() => setCompose(true)}>Soạn câu mới</button><button className="btn primary" onClick={() => setPick(true)}><Plus size={18} />Chọn từ ngân hàng</button></div>}</div>
          {data.bp && <div className="notice between"><span>Bốc từ ma trận “{data.bp.name}”: {e.questions.length}/{data.need} câu.{e.questions.length < data.need! && <b> Còn thiếu {data.need! - e.questions.length} câu, hãy chọn thêm hoặc soạn mới.</b>} Đề chưa được lưu.</span><button className="btn" disabled={busy} onClick={redraw}><Dices size={18} />Bốc lại cả đề</button></div>}
          {e.has_attempts && <p className="notice">Đã có học sinh làm bài nên danh sách câu được giữ nguyên. Muốn đổi câu hỏi, hãy nhân bản đề.</p>}
          {!e.questions.length ? <Empty title="Đề chưa có câu hỏi">Chọn câu từ ngân hàng hoặc soạn câu mới.</Empty> : QTYPES.map((t) => {
            const list = e.questions.filter((q) => q.type === t)
            return !!list.length && <div key={t}><h3>{TYPES[t].part} ({list.length} câu)</h3><ol className="picked">{list.map((q, i) => (
              <li key={q.id}><b>{i + 1}</b><div><MathText text={q.content} /><small>{LEVELS[q.level]}{q.topic && ` · ${q.topic}`}{q.lesson && ` · ${q.lesson}`}</small></div>
                {!e.has_attempts && <div className="row-actions">
                  <button className="icon" aria-label="Lên" disabled={!i} onClick={() => move(q, -1)}><ArrowUp size={16} /></button>
                  <button className="icon" aria-label="Xuống" disabled={i === list.length - 1} onClick={() => move(q, 1)}><ArrowDown size={16} /></button>
                  {q.topic_id && <button className="icon" aria-label="Đổi câu khác" title="Đổi câu khác cùng chủ đề, bài, dạng, mức độ" disabled={busy} onClick={() => swap(q)}><RefreshCw size={16} /></button>}
                  <button className="icon" aria-label="Bỏ khỏi đề" onClick={() => set({ questions: e.questions.filter((x) => x !== q) })}><X size={16} /></button></div>}
              </li>))}</ol></div>
          })}
        </section>
      </div>
      {pick && <Picker cat={cat} init={e} chosen={e.questions} onClose={() => setPick(false)} onDone={(questions) => { set({ questions }); setPick(false) }} />}
      {compose && <Editor cat={cat} init={{ subject_id: e.subject_id, grade: e.grade }} onClose={() => setCompose(false)} onSaved={async (qid) => {
        // Lấy lại câu vừa lưu (đứng đầu danh sách câu của tôi) để đưa vào đề
        try {
          const r = await rpc('list_questions', { p_filter: { mine: true } }), q = r.rows.find((x: Question) => x.id === qid)
          if (q) setE((x) => ({ ...x!, questions: [...x!.questions, q] }))
        } catch (x) { toastError(x) }
      }} />}
    </>
  )
}

function Picker({ cat, init, chosen, onClose, onDone }: { cat: Catalog; init: { subject_id: number; grade: number }; chosen: Question[]; onClose: () => void; onDone: (q: Question[]) => void }) {
  const { user } = useAuth(), l = useQuestionList({ usable: true, subject_id: init.subject_id, grade: init.grade }), [sel, setSel] = useState(chosen)
  const has = (q: Question) => sel.some((x) => x.id === q.id)
  const toggle = (q: Question) => setSel(has(q) ? sel.filter((x) => x.id !== q.id) : [...sel, q])
  const rows = l.data?.rows ?? [], rest = rows.filter((q) => !has(q))
  return (
    <Modal wide title="Chọn câu hỏi từ ngân hàng" onClose={onClose} footer={<>
      <span className="muted">Đã chọn: {QTYPES.map((t) => `${sel.filter((q) => q.type === t).length} ${TYPES[t].name.toLowerCase()}`).join(', ')}</span>
      <button className="btn primary" onClick={() => onDone(sel)}>Đưa {sel.length} câu vào đề</button></>}>
      <Filters l={l} cat={cat} />
      {user!.role === 'admin' && <p className="muted">Chỉ hiện câu của bạn và câu giáo viên đã chia sẻ. Muốn dùng câu khác, vào Ngân hàng câu hỏi, chọn câu rồi bấm Chia sẻ để xin giáo viên ra câu đồng ý.</p>}
      {l.error ? <Failed error={l.error} retry={l.reload} /> : !l.data ? <Loading /> : !rows.length ? <Empty title="Không có câu phù hợp">Thử bỏ bớt điều kiện lọc.</Empty> : <>
        {rest.length > 0 && <button className="btn link" onClick={() => setSel([...sel, ...rest])}>Chọn cả {rest.length} câu trong trang này</button>}
        <ul className="picklist">{rows.map((q) => <li key={q.id}><label><input type="checkbox" checked={has(q)} onChange={() => toggle(q)} />
          <div><div className="meta"><span className={'tag ' + q.type}>{TYPES[q.type].name}</span><span>{LEVELS[q.level]}</span><span>{q.topic}{q.lesson && ` · ${q.lesson}`}</span></div><MathText text={q.content} /></div></label></li>)}</ul>
        <Pager page={l.page} size={l.size} total={l.data.total} set={l.setPage} /></>}
    </Modal>
  )
}
