import { useEffect, useState } from 'react'
import { FileUp, ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { rpc, type Catalog, type PaperQ, type QType, type Question } from '../lib/api'
import { ABC, LEVELS, parseQuestions, QTYPES, shrinkImage, TYPES } from '../lib/util'
import { ask, Empty, Failed, Field, Loading, Modal, PageHead, Pager, toast, toastError, useBusy, useLoad } from '../components/ui'
import { MathText, QuestionCard } from '../components/question'

const META = 'onluyen.meta' // nhớ môn, khối vừa dùng để soạn liên tiếp cho nhanh
const lastMeta = () => { try { return JSON.parse(localStorage.getItem(META) ?? '{}') } catch { return {} } }
/** Dữ liệu ngân hàng -> dạng xem có đáp án */
export const asKey = (q: any): PaperQ => ({ ...q, given: null, ratio: null })

export function useQuestionList(size = 30) {
  const [f, setF] = useState<Record<string, any>>({ search: '' }), [page, setPage] = useState(0), [search, setSearch] = useState('')
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.search === search ? x : { ...x, search })), 300); return () => clearTimeout(t) }, [search])
  useEffect(() => setPage(0), [f])
  const list = useLoad<{ total: number; rows: Question[] }>(() => rpc('list_questions', { p_filter: f, p_page: page }), [f, page])
  return { ...list, f, setF, page, setPage, search, setSearch, size }
}
export function Filters({ l, cat }: { l: ReturnType<typeof useQuestionList>; cat: Catalog }) {
  const sel = (k: string, all: string, opts: [string | number, string][]) => (
    <select aria-label={all} value={l.f[k] ?? ''} onChange={(e) => l.setF({ ...l.f, [k]: e.target.value || null })}>
      <option value="">{all}</option>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  )
  return (
    <div className="filters">
      <input type="search" placeholder="Tìm nội dung, chủ đề" aria-label="Tìm câu hỏi" value={l.search} onChange={(e) => l.setSearch(e.target.value)} />
      {sel('subject_id', 'Mọi môn', cat.subjects.map((s) => [s.id, s.name]))}
      {sel('grade', 'Mọi khối', [10, 11, 12].map((g) => [g, `Khối ${g}`]))}
      {sel('type', 'Mọi dạng', QTYPES.map((t) => [t, TYPES[t].name]))}
      {sel('level', 'Mọi mức độ', [1, 2, 3].map((n) => [n, LEVELS[n]]))}
      <label className="check"><input type="checkbox" checked={!!l.f.mine} onChange={(e) => l.setF({ ...l.f, mine: e.target.checked })} />Của tôi</label>
    </div>
  )
}

export default function Questions() {
  const cat = useLoad<Catalog>(() => rpc('catalog'), []), l = useQuestionList()
  const [edit, setEdit] = useState<Partial<Question> | null>(null), [imp, setImp] = useState(false), [view, setView] = useState<number | null>(null)
  if (cat.error) return <Failed error={cat.error} retry={cat.reload} />
  if (!cat.data) return <Loading />
  const del = async (q: Question) => {
    if (!await ask('Xóa câu hỏi?', q.used ? 'Câu này đang nằm trong đề thi. Nó sẽ được ẩn khỏi ngân hàng, các đề đã có không bị ảnh hưởng.' : 'Câu hỏi sẽ bị xóa vĩnh viễn.', 'Xóa', true)) return
    try { await rpc('delete_question', { p_id: q.id }); toast('Đã xóa câu hỏi'); l.reload() } catch (e) { toastError(e) }
  }
  return (
    <>
      <PageHead title="Ngân hàng câu hỏi" sub={l.data ? `${l.data.total} câu phù hợp` : ' '}>
        <button className="btn" onClick={() => setImp(true)}><FileUp size={18} />Nhập từ Word</button>
        <button className="btn primary" onClick={() => setEdit({})}><Plus size={18} />Soạn câu hỏi</button>
      </PageHead>
      <Filters l={l} cat={cat.data} />
      {l.error ? <Failed error={l.error} retry={l.reload} /> : !l.data ? <Loading /> : !l.data.rows.length ? (
        <Empty title="Chưa có câu hỏi phù hợp">Soạn từng câu, hoặc dán cả đề từ Word để nhập nhanh.</Empty>
      ) : (
        <ul className="qlist">{l.data.rows.map((q) => (
          <li key={q.id}>
            <div className="qlist-main">
              <div className="meta"><span className={'tag ' + q.type}>{TYPES[q.type].name}</span><span>{q.subject} {q.grade}</span><span>{LEVELS[q.level]}</span>{q.topic && <span>{q.topic}</span>}
                {!q.mine && <span>của {q.owner}</span>}{!!q.used && <span>dùng trong {q.used} đề</span>}</div>
              <button className="qlist-text" aria-expanded={view === q.id} onClick={() => setView(view === q.id ? null : q.id!)}><MathText text={q.content} /></button>
              {view === q.id && <QuestionCard q={asKey(q)} no={1} review value={null} />}
            </div>
            {q.mine && <div className="row-actions">
              <button className="icon" aria-label="Sửa" title="Sửa" onClick={() => setEdit(q)}><Pencil size={17} /></button>
              <button className="icon" aria-label="Xóa" title="Xóa" onClick={() => del(q)}><Trash2 size={17} /></button>
            </div>}
          </li>))}</ul>
      )}
      {l.data && <Pager page={l.page} size={l.size} total={l.data.total} set={l.setPage} />}
      {edit && <Editor cat={cat.data} init={edit} onClose={() => setEdit(null)} onSaved={l.reload} />}
      {imp && <Import cat={cat.data} onClose={() => setImp(false)} onSaved={l.reload} />}
    </>
  )
}

const blank = (t: QType) => t === 'mcq' ? { options: ['', '', '', ''], answer: null } : t === 'tf' ? { options: ['', '', '', ''], answer: [null, null, null, null] } : { options: [], answer: [''] }

export function Editor({ cat, init, onClose, onSaved }: { cat: Catalog; init: Partial<Question>; onClose: () => void; onSaved: (id: number) => void }) {
  const [q, setQ] = useState<Question>(() => ({ subject_id: cat.subjects[0]?.id, grade: 12, topic: '', level: 1, ...lastMeta(), type: 'mcq', content: '', image: null, explanation: '', shared: false, ...blank('mcq'), ...init }))
  const [busy, run] = useBusy(), set = (p: Partial<Question>) => setQ((x) => ({ ...x, ...p }))
  const opt = (i: number, v: string) => set({ options: q.options.map((o, k) => (k === i ? v : o)) })
  const save = (again: boolean) => run(async () => {
    const { ids } = await rpc('save_questions', { p_rows: [{ ...q, answer: q.type === 'short' ? q.answer.filter((s: string) => s.trim()) : q.answer }] })
    localStorage.setItem(META, JSON.stringify({ subject_id: q.subject_id, grade: q.grade, topic: q.topic, level: q.level, shared: q.shared }))
    toast('Đã lưu câu hỏi'); onSaved(ids[0])
    if (again) setQ({ ...q, content: '', image: null, explanation: '', ...blank(q.type) }); else onClose()
  })
  return (
    <Modal wide title={q.id ? 'Sửa câu hỏi' : 'Soạn câu hỏi'} onClose={onClose} footer={<>
      {!q.id && <button className="btn" disabled={busy} onClick={() => save(true)}>Lưu và soạn câu tiếp</button>}
      <button className="btn primary" disabled={busy} onClick={() => save(false)}>Lưu câu hỏi</button></>}>
      <div className="editor">
        <div className="stack">
          <div className="seg" role="radiogroup" aria-label="Dạng câu hỏi">{QTYPES.map((t) => (
            <label key={t} className={q.type === t ? 'on' : ''}><input type="radio" name="qtype" checked={q.type === t} onChange={() => set({ type: t, ...blank(t) })} />{TYPES[t].name}</label>))}</div>
          <MetaFields cat={cat} v={q} set={set} />
          <Field label="Nội dung câu hỏi" hint="Công thức đặt giữa hai dấu $, ví dụ $\frac{x+1}{2}$"><textarea rows={4} value={q.content} onChange={(e) => set({ content: e.target.value })} /></Field>
          <div className="img-row">
            {q.image && <img src={q.image} alt="Hình của câu hỏi" />}
            <label className="btn"><ImagePlus size={18} />{q.image ? 'Đổi hình' : 'Thêm hình'}<input type="file" accept="image/*" hidden onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''
              if (f) try { set({ image: await shrinkImage(f) }) } catch (x) { toastError(x) } }} /></label>
            {q.image && <button className="btn" onClick={() => set({ image: null })}>Bỏ hình</button>}
          </div>
          {q.type === 'mcq' && <fieldset><legend>Phương án (chọn chữ cái của đáp án đúng)</legend>
            {q.options.map((o, i) => <div className="opt-edit" key={i}>
              <label className={'bubble' + (q.answer === i ? ' on' : '')} title="Đáp án đúng"><input type="radio" name="ans" checked={q.answer === i} onChange={() => set({ answer: i })} aria-label={`${ABC[i]} là đáp án đúng`} />{ABC[i]}</label>
              <input value={o} aria-label={`Phương án ${ABC[i]}`} onChange={(e) => opt(i, e.target.value)} />
              {q.options.length > 2 && <button className="icon" aria-label={`Bỏ phương án ${ABC[i]}`} onClick={() => set({ options: q.options.filter((_, k) => k !== i), answer: q.answer === i ? null : q.answer > i ? q.answer - 1 : q.answer })}><X size={16} /></button>}
            </div>)}
            {q.options.length < 6 && <button className="btn link" onClick={() => set({ options: [...q.options, ''] })}><Plus size={16} />Thêm phương án</button>}
          </fieldset>}
          {q.type === 'tf' && <fieldset><legend>Bốn ý và đáp án từng ý</legend>
            {q.options.map((o, i) => <div className="opt-edit" key={i}><b>{'abcd'[i]})</b><input value={o} aria-label={`Ý ${'abcd'[i]}`} onChange={(e) => opt(i, e.target.value)} />
              <div className="tf-pick">{[true, false].map((v) => <label key={String(v)} className={'pill' + (q.answer[i] === v ? ' on' : '')}><input type="radio" name={`tf${i}`} checked={q.answer[i] === v}
                onChange={() => set({ answer: q.answer.map((x: any, k: number) => (k === i ? v : x)) })} />{v ? 'Đúng' : 'Sai'}</label>)}</div></div>)}
          </fieldset>}
          {q.type === 'short' && <fieldset><legend>Đáp án được chấp nhận</legend>
            {q.answer.map((s: string, i: number) => <div className="opt-edit" key={i}><input value={s} aria-label={`Đáp án ${i + 1}`} onChange={(e) => set({ answer: q.answer.map((x: string, k: number) => (k === i ? e.target.value : x)) })} />
              {q.answer.length > 1 && <button className="icon" aria-label="Bỏ đáp án" onClick={() => set({ answer: q.answer.filter((_: string, k: number) => k !== i) })}><X size={16} /></button>}</div>)}
            <button className="btn link" onClick={() => set({ answer: [...q.answer, ''] })}><Plus size={16} />Thêm cách viết khác</button>
            <small>12,5 và 12.5 và 12,50 được coi là như nhau. Không phân biệt chữ hoa, chữ thường.</small>
          </fieldset>}
          <Field label="Lời giải (không bắt buộc)"><textarea rows={3} value={q.explanation} onChange={(e) => set({ explanation: e.target.value })} /></Field>
        </div>
        <div className="preview"><h3>Học sinh sẽ thấy</h3><QuestionCard q={{ ...asKey(q), id: 0 }} no={1} review value={null} /></div>
      </div>
    </Modal>
  )
}

function MetaFields({ cat, v, set }: { cat: Catalog; v: Pick<Question, 'subject_id' | 'grade' | 'topic' | 'level' | 'shared'>; set: (p: Partial<Question>) => void }) {
  return (
    <div className="grid4">
      <Field label="Môn"><select value={v.subject_id} onChange={(e) => set({ subject_id: +e.target.value })}>{cat.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field label="Khối"><select value={v.grade} onChange={(e) => set({ grade: +e.target.value })}>{[10, 11, 12].map((g) => <option key={g}>{g}</option>)}</select></Field>
      <Field label="Mức độ"><select value={v.level} onChange={(e) => set({ level: +e.target.value })}>{[1, 2, 3].map((n) => <option key={n} value={n}>{LEVELS[n]}</option>)}</select></Field>
      <Field label="Chủ đề"><input value={v.topic} onChange={(e) => set({ topic: e.target.value })} /></Field>
      <label className="check"><input type="checkbox" checked={v.shared} onChange={(e) => set({ shared: e.target.checked })} />Cho giáo viên khác dùng chung</label>
    </div>
  )
}

const SAMPLE = `Câu 1. Nghiệm của phương trình $2x - 6 = 0$ là
A. $x = 2$
B. $x = 3$
C. $x = 6$
D. $x = -3$
Đáp án: B
Lời giải: $2x = 6$ nên $x = 3$.

Câu 2. Cho hàm số $y = x^2$. Xét tính đúng sai:
a) Đồ thị là một parabol.
b) Hàm số đồng biến trên $\\mathbb{R}$.
c) Hàm số có giá trị nhỏ nhất bằng $0$.
d) Đồ thị đi qua điểm $(1; 2)$.
Đáp án: Đ S Đ S

Câu 3. Tính $\\dfrac{5}{2}$ dưới dạng số thập phân.
Đáp án: 2,5`

function Import({ cat, onClose, onSaved }: { cat: Catalog; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(''), [busy, run] = useBusy()
  const [meta, setMeta] = useState<any>(() => ({ subject_id: cat.subjects[0]?.id, grade: 12, topic: '', level: 1, shared: false, ...lastMeta() }))
  const qs = parseQuestions(text), good = qs.filter((q) => !q.error)
  const save = () => run(async () => {
    // Một lần gửi là một giao dịch: hoặc lưu hết, hoặc không lưu câu nào
    await rpc('save_questions', { p_rows: good.map((q) => ({ ...q, ...meta })) })
    toast(`Đã nhập ${good.length} câu`); onSaved(); onClose()
  })
  return (
    <Modal wide title="Nhập câu hỏi từ Word" onClose={onClose} footer={<>
      <span className="muted">{qs.length ? `${good.length} câu hợp lệ${qs.length > good.length ? `, ${qs.length - good.length} câu cần sửa sẽ không được nhập` : ''}` : ''}</span>
      <button className="btn primary" disabled={busy || !good.length} onClick={save}>Nhập {good.length || ''} câu</button></>}>
      <div className="editor">
        <div className="stack">
          <MetaFields cat={cat} v={meta} set={(p) => setMeta({ ...meta, ...p })} />
          <Field label="Dán nội dung đề" hint="Mỗi câu bắt đầu bằng “Câu 1.”. Dạng câu được nhận ra tự động: A. B. C. D. là nhiều phương án; a) b) c) d) là đúng/sai; không có phương án là trả lời ngắn. Hình ảnh cần thêm sau.">
            <textarea rows={18} value={text} onChange={(e) => setText(e.target.value)} placeholder={SAMPLE} /></Field>
          {!text && <button className="btn" onClick={() => setText(SAMPLE)}>Điền thử mẫu</button>}
        </div>
        <div className="preview"><h3>Kết quả nhận dạng</h3>
          {!qs.length ? <p className="muted">Các câu nhận ra được sẽ hiện ở đây để kiểm tra trước khi nhập.</p> : qs.map((q, i) => (
            <div key={i}>{q.error && <p className="error">Câu {i + 1}: {q.error}</p>}<QuestionCard q={{ ...asKey(q), id: -i - 1 }} no={i + 1} review value={null} /></div>))}
        </div>
      </div>
    </Modal>
  )
}
