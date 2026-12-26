import { lazy, Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileUp, ImagePlus, Pencil, Plus, Share2, Trash2, X } from 'lucide-react'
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
/** Phần thông tin đủ để thao tác trên nhiều câu đang chọn */
type Picked = Pick<Question, 'id' | 'subject_id' | 'grade' | 'topic_id' | 'used' | 'own' | 'shared' | 'share_ask'>
const ImportQuestions = lazy(() => import('./ImportQuestions'))
/** Dữ liệu ngân hàng -> dạng xem có đáp án */
export const asKey = (q: any): PaperQ => ({ ...q, given: null, ratio: null })

export function useQuestionList(init: Record<string, any> = {}, size = 30) {
  const [f, setF] = useState<Record<string, any>>({ search: '', ...init }), [page, setPage] = useState(0), [search, setSearch] = useState('')
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.search === search ? x : { ...x, search })), 300); return () => clearTimeout(t) }, [search])
  useEffect(() => setPage(0), [f])
  const list = useLoad<{ total: number; asks: number; rows: Question[] }>(() => rpc('list_questions', { p_filter: f, p_page: page }), [f, page])
  // Trang cuối vừa bị xóa hết câu: lùi về trang còn câu
  useEffect(() => { if (list.data && !list.data.rows.length && page > 0) setPage(Math.max(0, Math.min(page, Math.ceil(list.data.total / size)) - 1)) }, [list.data])
  return { ...list, f, setF, page, setPage, search, setSearch, size }
}
export function Filters({ l, cat, share }: { l: ReturnType<typeof useQuestionList>; cat: Catalog; share?: boolean }) {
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
      {share && sel('share', 'Mọi trạng thái', [['yes', 'Đang dùng chung'], ['no', 'Chưa dùng chung'], ['wait', 'Chờ đồng ý chia sẻ']])}
      <label className="check"><input type="checkbox" checked={!!l.f.mine} onChange={(e) => l.setF({ ...l.f, mine: e.target.checked })} />Của tôi</label>
    </div>
  )
}

export default function Questions() {
  const cat = useLoad<Catalog>(() => rpc('catalog'), []), [qs] = useSearchParams()
  const l = useQuestionList({ subject_id: qs.get('mon'), grade: qs.get('khoi'), topic_id: qs.get('chude'), lesson_id: qs.get('bai'), share: qs.get('chiase') })
  const refresh = () => { l.reload(); cat.reload() }
  const [edit, setEdit] = useState<Partial<Question> | null>(null), [imp, setImp] = useState(false), [view, setView] = useState<number | null>(null), [picked, setPicked] = useState<Picked[]>([]), [busy, run] = useBusy()
  if (cat.error) return <Failed error={cat.error} retry={cat.reload} />
  if (!cat.data) return <Loading />
  const on = (q: Question) => picked.some((x) => x.id === q.id), mine = l.data?.rows.filter((q) => q.mine) ?? [], all = mine.length > 0 && mine.every(on)
  const del = async (q: Question) => {
    if (!await ask('Xóa câu hỏi?', q.used ? 'Câu này đang nằm trong đề thi. Nó sẽ được ẩn khỏi ngân hàng, các đề đã có không bị ảnh hưởng.' : 'Câu hỏi sẽ bị xóa vĩnh viễn.', 'Xóa', true)) return
    try { await rpc('delete_question', { p_id: q.id }); toast('Đã xóa câu hỏi'); setPicked((p) => p.filter((x) => x.id !== q.id)); l.reload() } catch (e) { toastError(e) }
  }
  /** Gửi các câu đang chọn theo từng phần 500 câu. Xong hay lỗi đều bỏ chọn và tải lại, để không còn giữ câu đã đổi. */
  const each = async (fn: string, list: Picked[], args: Record<string, unknown> = {}) => {
    const sum: Record<string, number> = {}; let sent = 0
    try {
      for (; sent < list.length; sent += 500) for (const [k, v] of Object.entries(await rpc<Record<string, number>>(fn, { p_ids: list.slice(sent, sent + 500).map((q) => q.id), ...args }))) sum[k] = (sum[k] ?? 0) + v
      return sum
    } catch (e) { throw sent ? new Error(`Mới xử lý ${sent}/${list.length} câu. ${(e as Error).message}`) : e } finally { setPicked([]); refresh() }
  }
  const delMany = async () => {
    const used = picked.filter((q) => q.used).length, n = picked.length, other = picked.filter((q) => !q.own).length
    if (!await ask(`Xóa ${n} câu hỏi?`, [other && `Trong đó có ${other} câu của giáo viên khác.`, n > used && `${n - used} câu sẽ bị xóa vĩnh viễn, không khôi phục được.`, used && `${used} câu đang nằm trong đề thi sẽ được ẩn khỏi ngân hàng, các đề đã có không bị ảnh hưởng.`].filter(Boolean).join(' '), `Xóa ${n} câu`, true)) return
    await each('delete_questions', picked); toast(`Đã xóa ${n} câu hỏi`)
  }
  const share = async () => {
    const own = picked.filter((q) => q.own && !q.shared), other = picked.filter((q) => !q.own && !q.shared && q.share_ask !== 'wait'), rest = picked.length - own.length - other.length
    if (!own.length && !other.length) throw new Error('Các câu đã chọn đều đang dùng chung hoặc đang chờ đồng ý.')
    if (!await ask('Chia sẻ cho giáo viên khác?', [own.length && `${own.length} câu của thầy/cô sẽ được dùng chung ngay: giáo viên khác xem và đưa vào đề được, nhưng không sửa, xóa được.`,
      other.length && `${other.length} câu của giáo viên khác: hệ thống gửi yêu cầu, giáo viên ra câu đồng ý thì câu mới được dùng chung.`, rest && `${rest} câu đã dùng chung hoặc đang chờ đồng ý, giữ nguyên.`].filter(Boolean).join(' '), own.length ? 'Chia sẻ' : 'Gửi yêu cầu')) return
    const r = await each('share_questions', [...own, ...other], { p_shared: true })
    toast([r.done && `Đã chia sẻ ${r.done} câu`, r.asked && `Đã gửi yêu cầu chia sẻ ${r.asked} câu`].filter(Boolean).join('. ') || 'Không có câu nào thay đổi')
  }
  const own = picked.filter((q) => q.own && q.shared), asked = picked.filter((q) => !q.own && q.share_ask === 'wait'), waiting = picked.filter((q) => q.own && q.share_ask === 'wait')
  const unshare = async () => {
    if (!await ask('Ngừng chia sẻ?', [own.length && `${own.length} câu của thầy/cô sẽ không còn dùng chung. Đề thi đã có các câu này không bị ảnh hưởng.`, asked.length && `Rút yêu cầu chia sẻ ${asked.length} câu của giáo viên khác.`].filter(Boolean).join(' '), 'Ngừng chia sẻ')) return
    const r = await each('share_questions', [...own, ...asked], { p_shared: false })
    toast([r.done && `Đã ngừng chia sẻ ${r.done} câu`, r.asked && `Đã rút yêu cầu ${r.asked} câu`].filter(Boolean).join('. ') || 'Không có câu nào thay đổi')
  }
  const answerAll = async (ok: boolean) => {
    if (!await ask(ok ? 'Đồng ý chia sẻ?' : 'Không đồng ý chia sẻ?', ok ? `Cả ${l.data!.asks} câu đang được xin sẽ dùng chung cho mọi giáo viên. Thầy/cô có thể ngừng chia sẻ bất cứ lúc nào.` : `Cả ${l.data!.asks} câu đang được xin vẫn chỉ mình thầy/cô và quản trị viên thấy.`, ok ? 'Đồng ý tất cả' : 'Không đồng ý')) return
    const r = await rpc('answer_share', { p_ok: ok }); setPicked([]); refresh(); if (l.f.share === 'wait') l.setF({ ...l.f, share: null }); toast(ok ? `Đã chia sẻ ${r.count} câu` : `Đã từ chối ${r.count} câu`)
  }
  const pickAll = async () => { const r = await rpc<Picked[]>('question_ids', { p_filter: l.f }); setPicked([...picked, ...r.filter((q) => !picked.some((x) => x.id === q.id))]) }
  return (
    <>
      <PageHead title="Ngân hàng câu hỏi" sub={l.data ? `${l.data.total} câu phù hợp` : ' '}>
        <button className="btn" onClick={() => setImp(true)}><FileUp size={18} />Nhập từ Word, Excel</button>
        <button className="btn primary" onClick={() => setEdit({})}><Plus size={18} />Soạn câu hỏi</button>
      </PageHead>
      {!!l.data?.asks && <div className="ask-bar"><p><b>Quản trị viên xin chia sẻ {l.data.asks} câu hỏi của thầy/cô</b> cho giáo viên khác dùng chung.</p>
        {l.f.share !== 'wait' && <button className="btn" onClick={() => l.setF({ search: l.search, share: 'wait', mine: true })}>Xem các câu</button>}
        <button className="btn primary" disabled={busy} onClick={() => run(() => answerAll(true))}>Đồng ý tất cả</button><button className="btn" disabled={busy} onClick={() => run(() => answerAll(false))}>Không đồng ý</button></div>}
      <Filters l={l} cat={cat.data} share />
      {(mine.length > 0 || picked.length > 0) && <div className="bulk"><label className="check"><input type="checkbox" checked={all} onChange={() => setPicked(all ? picked.filter((x) => !mine.some((q) => q.id === x.id)) : [...picked, ...mine.filter((q) => !on(q))])} />Chọn cả trang này</label>
        {(l.data?.total ?? 0) > l.size && <button className="btn link" disabled={busy} onClick={() => run(pickAll)}>Chọn tất cả các trang</button>}
        {picked.length > 0 && <div className="actions"><b>Đã chọn {picked.length} câu</b>
          <button className="btn" disabled={busy} onClick={() => run(share)}><Share2 size={17} />Chia sẻ</button>
          {own.length + asked.length > 0 && <button className="btn" disabled={busy} onClick={() => run(unshare)}>{own.length ? 'Ngừng chia sẻ' : 'Rút yêu cầu'}</button>}
          {waiting.length > 0 && <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await each('answer_share', waiting, { p_ok: false }); toast(`Đã từ chối ${r.count} câu`) })}>Không đồng ý chia sẻ</button>}
          <button className="btn danger" disabled={busy} onClick={() => run(delMany)}><Trash2 size={17} />Xóa {picked.length} câu</button><button className="btn link" disabled={busy} onClick={() => setPicked([])}>Bỏ chọn</button></div>}
        {picked.length ? <Assign key={[...new Set(picked.map((q) => `${q.subject_id}|${q.grade}|${q.topic_id}`))].join()} cat={cat.data} list={picked} save={(args) => each('assign_questions', picked, args)} /> : <small>Chọn nhiều câu để chia sẻ, xếp vào bài học, đổi mức độ hoặc xóa cùng lúc.</small>}</div>}
      {l.error ? <Failed error={l.error} retry={l.reload} /> : !l.data ? <Loading /> : !l.data.rows.length ? (
        <Empty title="Chưa có câu hỏi phù hợp">Soạn từng câu, hoặc nhập cả đề từ tệp Word, Excel.</Empty>
      ) : (
        <ul className="qlist">{l.data.rows.map((q) => (
          <li key={q.id} className={on(q) ? 'picked-row' : ''}>
            {q.mine && <input type="checkbox" aria-label="Chọn câu này" checked={on(q)} onChange={() => setPicked(on(q) ? picked.filter((x) => x.id !== q.id) : [...picked, q])} />}
            <div className="qlist-main">
              <div className="meta"><span className={'tag ' + q.type}>{TYPES[q.type].name}</span><span>{q.subject} {q.grade}</span><span>{LEVELS[q.level]}</span><span>{q.topic || 'Chưa xếp chủ đề'}{q.lesson ? ` · ${q.lesson}` : cat.data!.lessons.some((x) => x.topic_id === q.topic_id) && ' · chưa xếp bài'}</span>
                {!q.own && <span>của {q.owner}</span>}{q.shared && <span className="tag open">Dùng chung</span>}
                {q.share_ask === 'wait' && <span className="tag tf">{q.own ? 'Được xin chia sẻ' : 'Chờ đồng ý chia sẻ'}</span>}{q.share_ask === 'no' && !q.own && <span className="tag closed">Không đồng ý chia sẻ</span>}{!!q.used && <span>dùng trong {q.used} đề</span>}</div>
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

/** Xếp các câu đang chọn vào một bài, hoặc đổi mức độ */
function Assign({ cat, list, save }: { cat: Catalog; list: Picked[]; save: (args: Record<string, unknown>) => Promise<Record<string, number>> }) {
  const same = <K extends 'subject_id' | 'grade' | 'topic_id'>(k: K) => (list.every((q) => q[k] === list[0][k]) ? list[0][k] : null)
  const subject = same('subject_id'), grade = same('grade'), ok = subject != null && grade != null
  const [topic, setTopic] = useState<number | null>(same('topic_id') as number | null), [lesson, setLesson] = useState('keep'), [level, setLevel] = useState(''), [busy, run] = useBusy()
  const topics = cat.topics.filter((t) => t.subject_id === subject && t.grade === grade), lessons = cat.lessons.filter((l) => l.topic_id === topic)
  const moves = !!topic && (lesson !== 'keep' || topic !== same('topic_id'))
  const go = () => run(async () => {
    const r = await save({ p_topic: moves ? topic : null, p_lesson: moves ? Number(lesson) || null : null, p_level: +level || null })
    toast(`Đã cập nhật ${r.count} câu`)
  })
  return (
    <div className="assign"><span>Xếp lại:</span>
      {ok ? <><select aria-label="Chuyển tới chủ đề" value={topic ?? ''} onChange={(e) => { setTopic(+e.target.value || null); setLesson(+e.target.value === same('topic_id') ? 'keep' : '') }}><option value="">Giữ nguyên chủ đề</option>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <select aria-label="Chuyển tới bài học" value={lesson} disabled={!topic} onChange={(e) => setLesson(e.target.value)}>{(!topic || topic === same('topic_id')) && <option value="keep">Giữ nguyên bài</option>}<option value="">Chưa xếp bài</option>{lessons.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></>
        : <small>Các câu khác môn hoặc khác khối, chỉ đổi được mức độ.</small>}
      <select aria-label="Đổi mức độ" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Giữ mức độ</option>{[1, 2, 3].map((n) => <option key={n} value={n}>{LEVELS[n]}</option>)}</select>
      <button className="btn primary" disabled={busy || (!moves && !level)} onClick={go}>Áp dụng</button></div>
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
    if (q.own !== false) saveMeta(q)
    toast('Đã lưu câu hỏi'); onSaved(ids[0])
    if (again) setQ({ ...q, pic: false, content: '', image: null, explanation: '', ...blank(q.type) }); else onClose()
  })
  return (
    <Modal wide title={q.id ? 'Sửa câu hỏi' : 'Soạn câu hỏi'} onClose={onClose} footer={<>
      {!q.id && <button className="btn" disabled={busy} onClick={() => save(true)}>Lưu và soạn câu tiếp</button>}
      <button className="btn primary" disabled={busy} onClick={() => save(false)}>Lưu câu hỏi</button></>}>
      <div className="editor">
        <div className="stack">
          <div className="seg" role="radiogroup" aria-label="Dạng câu hỏi">{QTYPES.map((t) => (
            <label key={t} className={q.type === t ? 'on' : ''}><input type="radio" name="qtype" checked={q.type === t} onChange={() => set({ type: t, ...blank(t), ...(q.pic && t !== 'short' ? { options: t === 'mcq' ? ['A', 'B', 'C', 'D'] : ['a', 'b', 'c', 'd'] } : {}) })} />{TYPES[t].name}</label>))}</div>
          <MetaFields cat={cat} v={q} set={set} foreign={q.own === false} />
          {q.pic && <p className="notice">Câu này cắt từ đề PDF: học sinh nhìn ảnh, phương án nằm trong ảnh. Chữ bên dưới chỉ dùng để tìm kiếm.</p>}
          <Field label="Nội dung câu hỏi" hint={q.pic ? undefined : 'Công thức đặt giữa hai dấu $, ví dụ $\\frac{x+1}{2}$'}><textarea rows={4} value={q.content} onChange={(e) => set({ content: e.target.value })} /></Field>
          <div className="img-row">
            {q.image && <img src={q.image} alt="Hình của câu hỏi" />}
            <label className="btn"><ImagePlus size={18} />{q.image ? 'Đổi hình' : 'Thêm hình'}<input type="file" accept="image/*" hidden onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''
              if (f) try { set({ image: await shrinkImage([f]) }) } catch (x) { toastError(x) } }} /></label>
            {q.image && !q.pic && <button className="btn" onClick={() => set({ image: null })}>Bỏ hình</button>}
          </div>
          {q.type === 'mcq' && <fieldset><legend>Phương án (chọn chữ cái của đáp án đúng)</legend>
            {q.options.map((o, i) => <div className="opt-edit" key={i}>
              <label className={'bubble' + (q.answer === i ? ' on' : '')} title="Đáp án đúng"><input type="radio" name="ans" checked={q.answer === i} onChange={() => set({ answer: i })} aria-label={`${ABC[i]} là đáp án đúng`} />{ABC[i]}</label>
              <input value={o} disabled={q.pic} aria-label={`Phương án ${ABC[i]}`} onChange={(e) => opt(i, e.target.value)} />
              {q.options.length > 2 && !q.pic && <button className="icon" aria-label={`Bỏ phương án ${ABC[i]}`} onClick={() => set({ options: q.options.filter((_, k) => k !== i), answer: q.answer === i ? null : q.answer > i ? q.answer - 1 : q.answer })}><X size={16} /></button>}
            </div>)}
            {q.options.length < 6 && !q.pic && <button className="btn link" onClick={() => set({ options: [...q.options, ''] })}><Plus size={16} />Thêm phương án</button>}
          </fieldset>}
          {q.type === 'tf' && <fieldset><legend>Bốn ý và đáp án từng ý</legend>
            {q.options.map((o, i) => <div className="opt-edit" key={i}><b>{'abcd'[i]})</b><input value={o} disabled={q.pic} aria-label={`Ý ${'abcd'[i]}`} onChange={(e) => opt(i, e.target.value)} />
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

export function MetaFields({ cat, v, set, topicLabel = 'Chủ đề', topicHint, lessonLabel = 'Bài học', levelLabel = 'Mức độ', foreign }: { foreign?: boolean; cat: Catalog; v: Meta; set: (p: Partial<Question>) => void; topicLabel?: string; topicHint?: string; lessonLabel?: string; levelLabel?: string }) {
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
      {foreign ? <small>Câu của giáo viên khác: chỉ người ra câu mới quyết định được việc dùng chung.</small> : <label className="check"><input type="checkbox" checked={v.shared} onChange={(e) => set({ shared: e.target.checked })} />Cho giáo viên khác dùng chung</label>}
    </div>
  )
}
