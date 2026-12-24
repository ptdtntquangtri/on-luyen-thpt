import { lazy, Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileUp, ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { rpc, type Catalog, type PaperQ, type QType, type Question } from '../lib/api'
import { ABC, LEVELS, QTYPES, shrinkImage, TYPES } from '../lib/util'
import { ask, Empty, Failed, Field, Loading, Modal, PageHead, Pager, toast, toastError, useBusy, useLoad } from '../components/ui'
import { MathText, QuestionCard } from '../components/question'

const META = 'onluyen.meta' // nhớ môn, khối vừa dùng để soạn liên tiếp cho nhanh
export type Meta = Pick<Question, 'subject_id' | 'grade' | 'topic_id' | 'lesson_id' | 'level' | 'shared'>
export const saveMeta = ({ subject_id, grade, topic_id, lesson_id, level, shared }: Meta) => localStorage.setItem(META, JSON.stringify({ subject_id, grade, topic_id, lesson_id, level, shared }))
/** Môn, khối, chủ đề dùng lần trước, bỏ những gì đã bị xóa */
export function startMeta(cat: Catalog): Meta {
  let m: Partial<Meta> = {}
  try { m = JSON.parse(localStorage.getItem(META) ?? '{}') } catch { /* dữ liệu cũ hỏng */ }
  const subject_id = cat.subjects.find((s) => s.id === m.subject_id)?.id ?? cat.subjects[0]?.id, grade = m.grade ?? 12
  const topic_id = cat.topics.find((t) => t.id === m.topic_id && t.subject_id === subject_id && t.grade === grade)?.id ?? null
  return { subject_id, grade, level: m.level ?? 1, shared: !!m.shared, topic_id, lesson_id: cat.lessons.find((l) => l.id === m.lesson_id && l.topic_id === topic_id)?.id ?? null }
}
const ImportQuestions = lazy(() => import('./ImportQuestions'))
/** Dữ liệu ngân hàng -> dạng xem có đáp án */
export const asKey = (q: any): PaperQ => ({ ...q, given: null, ratio: null })

export function useQuestionList(init: Record<string, any> = {}, size = 30) {
  const [f, setF] = useState<Record<string, any>>({ search: '', ...init }), [page, setPage] = useState(0), [search, setSearch] = useState('')
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.search === search ? x : { ...x, search })), 300); return () => clearTimeout(t) }, [search])
  useEffect(() => setPage(0), [f])
  const list = useLoad<{ total: number; rows: Question[] }>(() => rpc('list_questions', { p_filter: f, p_page: page }), [f, page])
  // Trang cuối vừa bị xóa hết câu: lùi về trang còn câu
  useEffect(() => { if (list.data && !list.data.rows.length && page > 0) setPage(Math.max(0, Math.min(page, Math.ceil(list.data.total / size)) - 1)) }, [list.data])
  return { ...list, f, setF, page, setPage, search, setSearch, size }
}
export function Filters({ l, cat }: { l: ReturnType<typeof useQuestionList>; cat: Catalog }) {
  const sel = (k: string, all: string, opts: [string | number, string][]) => (
    <select aria-label={all} value={l.f[k] ?? ''} onChange={(e) => l.setF({ ...l.f, ...(k === 'subject_id' || k === 'grade' ? { topic_id: null, lesson_id: null } : k === 'topic_id' ? { lesson_id: null } : {}), [k]: e.target.value || null })}>
      <option value="">{all}</option>{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  )
  return (
    <div className="filters">
      <input type="search" placeholder="Tìm nội dung, chủ đề" aria-label="Tìm câu hỏi" value={l.search} onChange={(e) => l.setSearch(e.target.value)} />
      {sel('subject_id', 'Mọi môn', cat.subjects.map((s) => [s.id, s.name]))}
      {sel('grade', 'Mọi khối', [10, 11, 12].map((g) => [g, `Khối ${g}`]))}
      {l.f.subject_id && sel('topic_id', 'Mọi chủ đề', cat.topics.filter((t) => t.subject_id === +l.f.subject_id && (!l.f.grade || t.grade === +l.f.grade)).map((t) => [t.id, l.f.grade ? t.name : `${t.name} (khối ${t.grade})`]))}
      {l.f.topic_id && cat.lessons.some((x) => x.topic_id === +l.f.topic_id) && sel('lesson_id', 'Mọi bài học', [['none', 'Chưa xếp bài'] as [string, string], ...cat.lessons.filter((x) => x.topic_id === +l.f.topic_id).map((x): [number, string] => [x.id, x.name])])}
      {sel('type', 'Mọi dạng', QTYPES.map((t) => [t, TYPES[t].name]))}
      {sel('level', 'Mọi mức độ', [1, 2, 3].map((n) => [n, LEVELS[n]]))}
      <label className="check"><input type="checkbox" checked={!!l.f.mine} onChange={(e) => l.setF({ ...l.f, mine: e.target.checked })} />Của tôi</label>
    </div>
  )
}

export default function Questions() {
  const cat = useLoad<Catalog>(() => rpc('catalog'), []), [qs] = useSearchParams()
  const l = useQuestionList({ subject_id: qs.get('mon'), grade: qs.get('khoi'), topic_id: qs.get('chude'), lesson_id: qs.get('bai') })
  const refresh = () => { l.reload(); cat.reload() }
  const [edit, setEdit] = useState<Partial<Question> | null>(null), [imp, setImp] = useState(false), [view, setView] = useState<number | null>(null), [picked, setPicked] = useState<Question[]>([])
  if (cat.error) return <Failed error={cat.error} retry={cat.reload} />
  if (!cat.data) return <Loading />
  const on = (q: Question) => picked.some((x) => x.id === q.id), mine = l.data?.rows.filter((q) => q.mine) ?? [], all = mine.length > 0 && mine.every(on)
  const del = async (q: Question) => {
    if (!await ask('Xóa câu hỏi?', q.used ? 'Câu này đang nằm trong đề thi. Nó sẽ được ẩn khỏi ngân hàng, các đề đã có không bị ảnh hưởng.' : 'Câu hỏi sẽ bị xóa vĩnh viễn.', 'Xóa', true)) return
    try { await rpc('delete_question', { p_id: q.id }); toast('Đã xóa câu hỏi'); setPicked((p) => p.filter((x) => x.id !== q.id)); l.reload() } catch (e) { toastError(e) }
  }
  const delMany = async () => {
    const used = picked.filter((q) => q.used).length, n = picked.length
    if (!await ask(`Xóa ${n} câu hỏi?`, [n > used && `${n - used} câu sẽ bị xóa vĩnh viễn, không khôi phục được.`, used && `${used} câu đang nằm trong đề thi sẽ được ẩn khỏi ngân hàng, các đề đã có không bị ảnh hưởng.`].filter(Boolean).join(' '), `Xóa ${n} câu`, true)) return
    let ok = 0, err: any
    // Mỗi lượt 5 câu để không dồn máy chủ; gặp lỗi thì dừng và báo đúng số câu đã xóa
    for (let i = 0; i < n && !err; i += 5) for (const r of await Promise.allSettled(picked.slice(i, i + 5).map((q) => rpc('delete_question', { p_id: q.id })))) r.status === 'fulfilled' ? ok++ : err = r.reason
    setPicked([]); refresh()
    if (err) throw new Error(`Đã xóa ${ok}/${n} câu, còn ${n - ok} câu chưa xóa được. ${err.message}`)
    toast(`Đã xóa ${n} câu hỏi`)
  }
  return (
    <>
      <PageHead title="Ngân hàng câu hỏi" sub={l.data ? `${l.data.total} câu phù hợp` : ' '}>
        <button className="btn" onClick={() => setImp(true)}><FileUp size={18} />Nhập từ Word, Excel</button>
        <button className="btn primary" onClick={() => setEdit({})}><Plus size={18} />Soạn câu hỏi</button>
      </PageHead>
      <Filters l={l} cat={cat.data} />
      {mine.length > 0 && <div className="bulk"><label className="check"><input type="checkbox" checked={all} onChange={() => setPicked(all ? picked.filter((x) => !mine.some((q) => q.id === x.id)) : [...picked, ...mine.filter((q) => !on(q))])} />Chọn cả trang này</label>
        {picked.length ? <Assign key={[...new Set(picked.map((q) => `${q.subject_id}|${q.grade}|${q.topic_id}`))].join()} cat={cat.data} list={picked} clear={() => setPicked([])} done={() => { setPicked([]); refresh() }} del={delMany} /> : <small>Chọn nhiều câu để xếp vào bài học, đổi mức độ hoặc xóa cùng lúc.</small>}</div>}
      {l.error ? <Failed error={l.error} retry={l.reload} /> : !l.data ? <Loading /> : !l.data.rows.length ? (
        <Empty title="Chưa có câu hỏi phù hợp">Soạn từng câu, hoặc nhập cả đề từ tệp Word, Excel.</Empty>
      ) : (
        <ul className="qlist">{l.data.rows.map((q) => (
          <li key={q.id} className={on(q) ? 'picked-row' : ''}>
            {q.mine && <input type="checkbox" aria-label="Chọn câu này" checked={on(q)} onChange={() => setPicked(on(q) ? picked.filter((x) => x.id !== q.id) : [...picked, q])} />}
            <div className="qlist-main">
              <div className="meta"><span className={'tag ' + q.type}>{TYPES[q.type].name}</span><span>{q.subject} {q.grade}</span><span>{LEVELS[q.level]}</span><span>{q.topic || 'Chưa xếp chủ đề'}{q.lesson ? ` · ${q.lesson}` : cat.data!.lessons.some((x) => x.topic_id === q.topic_id) && ' · chưa xếp bài'}</span>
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
      {edit && <Editor cat={cat.data} init={edit} onClose={() => setEdit(null)} onSaved={refresh} />}
      {imp && <Suspense><ImportQuestions cat={cat.data} onClose={() => setImp(false)} onSaved={refresh} /></Suspense>}
    </>
  )
}

/** Xếp các câu đang chọn vào một bài, đổi mức độ hoặc xóa */
function Assign({ cat, list, clear, done, del }: { cat: Catalog; list: Question[]; clear: () => void; done: () => void; del: () => Promise<void> }) {
  const same = <K extends 'subject_id' | 'grade' | 'topic_id'>(k: K) => (list.every((q) => q[k] === list[0][k]) ? list[0][k] : null)
  const subject = same('subject_id'), grade = same('grade'), ok = subject != null && grade != null
  const [topic, setTopic] = useState<number | null>(same('topic_id') as number | null), [lesson, setLesson] = useState('keep'), [level, setLevel] = useState(''), [busy, run] = useBusy()
  const topics = cat.topics.filter((t) => t.subject_id === subject && t.grade === grade), lessons = cat.lessons.filter((l) => l.topic_id === topic)
  const moves = !!topic && (lesson !== 'keep' || topic !== same('topic_id'))
  const go = () => run(async () => {
    const r = await rpc('assign_questions', { p_ids: list.map((q) => q.id), p_topic: moves ? topic : null, p_lesson: moves ? Number(lesson) || null : null, p_level: +level || null })
    toast(`Đã cập nhật ${r.count} câu`); done()
  })
  return (
    <div className="assign"><b>{list.length} câu</b>
      {ok ? <><select aria-label="Chuyển tới chủ đề" value={topic ?? ''} onChange={(e) => { setTopic(+e.target.value || null); setLesson(+e.target.value === same('topic_id') ? 'keep' : '') }}><option value="">Giữ nguyên chủ đề</option>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <select aria-label="Chuyển tới bài học" value={lesson} disabled={!topic} onChange={(e) => setLesson(e.target.value)}>{(!topic || topic === same('topic_id')) && <option value="keep">Giữ nguyên bài</option>}<option value="">Chưa xếp bài</option>{lessons.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></>
        : <small>Các câu khác môn hoặc khác khối, chỉ đổi được mức độ.</small>}
      <select aria-label="Đổi mức độ" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Giữ mức độ</option>{[1, 2, 3].map((n) => <option key={n} value={n}>{LEVELS[n]}</option>)}</select>
      <button className="btn primary" disabled={busy || (!moves && !level)} onClick={go}>Áp dụng</button><button className="btn danger" disabled={busy} onClick={() => run(del)}><Trash2 size={17} />Xóa {list.length} câu</button><button className="btn link" disabled={busy} onClick={clear}>Bỏ chọn</button></div>
  )
}

const blank = (t: QType) => t === 'mcq' ? { options: ['', '', '', ''], answer: null } : t === 'tf' ? { options: ['', '', '', ''], answer: [null, null, null, null] } : { options: [], answer: [''] }

export function Editor({ cat, init, onClose, onSaved }: { cat: Catalog; init: Partial<Question>; onClose: () => void; onSaved: (id: number) => void }) {
  const [q, setQ] = useState<Question>(() => {
    const x: Question = { ...startMeta(cat), type: 'mcq', content: '', image: null, explanation: '', ...(blank('mcq') as any), ...init }
    if (!cat.topics.some((t) => t.id === x.topic_id && t.subject_id === x.subject_id && t.grade === x.grade)) x.topic_id = null
    if (!cat.lessons.some((l) => l.id === x.lesson_id && l.topic_id === x.topic_id)) x.lesson_id = null
    return x
  })
  const [busy, run] = useBusy(), set = (p: Partial<Question>) => setQ((x) => ({ ...x, ...p }))
  const opt = (i: number, v: string) => set({ options: q.options.map((o, k) => (k === i ? v : o)) })
  const save = (again: boolean) => run(async () => {
    if (!q.topic_id) throw new Error('Chưa chọn chủ đề cho câu hỏi.')
    const { ids } = await rpc('save_questions', { p_rows: [{ ...q, answer: q.type === 'short' ? q.answer.filter((s: string) => s.trim()) : q.answer }] })
    saveMeta(q)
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
              if (f) try { set({ image: await shrinkImage([f]) }) } catch (x) { toastError(x) } }} /></label>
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

export function MetaFields({ cat, v, set, topicLabel = 'Chủ đề', topicHint, lessonLabel = 'Bài học', levelLabel = 'Mức độ' }: { cat: Catalog; v: Meta; set: (p: Partial<Question>) => void; topicLabel?: string; topicHint?: string; lessonLabel?: string; levelLabel?: string }) {
  const [adding, setAdding] = useState<string | null>(null), [lesson, setLesson] = useState<string | null>(null), [busy, run] = useBusy()
  const add = () => run(async () => {
    const { ids: [id] } = await rpc('add_topics', { p_subject: v.subject_id, p_grade: v.grade, p_names: [adding] })
    // Ghi thẳng vào danh mục đang dùng: tải lại cả danh mục sẽ làm mất phần đang soạn
    if (!cat.topics.some((t) => t.id === id)) cat.topics.push({ id, subject_id: v.subject_id, grade: v.grade, name: adding!.trim(), questions: 0, mine: true })
    set({ topic_id: id, lesson_id: null }); setAdding(null)
  })
  const topic = cat.topics.find((t) => t.id === v.topic_id)
  const addLesson = () => run(async () => {
    const { ids: [id] } = await rpc('add_lessons', { p_subject: v.subject_id, p_grade: v.grade, p_rows: [{ topic: topic!.name, lesson }] })
    if (!cat.lessons.some((l) => l.id === id)) cat.lessons.push({ id, topic_id: topic!.id, name: lesson!.trim(), questions: 0, mine: true })
    set({ lesson_id: id }); setLesson(null)
  })
  return (
    <div className="grid4">
      <Field label="Môn"><select value={v.subject_id} onChange={(e) => set({ subject_id: +e.target.value, topic_id: null, lesson_id: null })}>{cat.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field label="Khối"><select value={v.grade} onChange={(e) => set({ grade: +e.target.value, topic_id: null, lesson_id: null })}>{[10, 11, 12].map((g) => <option key={g}>{g}</option>)}</select></Field>
      <Field label={levelLabel}><select value={v.level} onChange={(e) => set({ level: +e.target.value })}>{[1, 2, 3].map((n) => <option key={n} value={n}>{LEVELS[n]}</option>)}</select></Field>
      {adding == null ? <Field label={topicLabel} hint={topicHint}><select value={v.topic_id ?? ''} onChange={(e) => (e.target.value === 'new' ? setAdding('') : set({ topic_id: +e.target.value || null, lesson_id: null }))}>
        <option value="">Chọn chủ đề</option>{cat.topics.filter((t) => t.subject_id === v.subject_id && t.grade === v.grade).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="new">+ Thêm chủ đề mới</option></select></Field>
        : <Field label="Tên chủ đề mới"><span className="add-topic"><input autoFocus maxLength={150} value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (adding.trim()) add() } }} />
          <button className="btn primary" disabled={busy || !adding.trim()} onClick={add}>Thêm</button><button className="icon" aria-label="Hủy" onClick={() => setAdding(null)}><X size={16} /></button></span></Field>}
      {lesson == null ? <Field label={lessonLabel} hint={topic ? undefined : 'Chọn chủ đề trước'}><select disabled={!topic} value={v.lesson_id ?? ''} onChange={(e) => (e.target.value === 'new' ? setLesson('') : set({ lesson_id: +e.target.value || null }))}>
        <option value="">Chưa xếp bài</option>{cat.lessons.filter((l) => l.topic_id === topic?.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}<option value="new">+ Thêm bài học mới</option></select></Field>
        : <Field label="Tên bài học mới"><span className="add-topic"><input autoFocus maxLength={150} value={lesson} onChange={(e) => setLesson(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (lesson.trim()) addLesson() } }} />
          <button className="btn primary" disabled={busy || !lesson.trim()} onClick={addLesson}>Thêm</button><button className="icon" aria-label="Hủy" onClick={() => setLesson(null)}><X size={16} /></button></span></Field>}
      <label className="check"><input type="checkbox" checked={v.shared} onChange={(e) => set({ shared: e.target.checked })} />Cho giáo viên khác dùng chung</label>
    </div>
  )
}
