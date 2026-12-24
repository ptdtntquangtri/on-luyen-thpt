import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Copy, Dices, Download, ListChecks, Plus, Trash2, X } from 'lucide-react'
import { rpc, type Catalog, type QType, type Topic } from '../lib/api'
import { cell, count, groupItems, itemKey, LV, newItem, saveMatrix, sortItems, sum, totals, type Blueprint, type Item, type Pool } from '../lib/matrix'
import { fmtScore, fmtTime, LEVELS, QTYPES, TYPES } from '../lib/util'
import { ask, Empty, Failed, Field, Loading, Modal, PageHead, toast, toastError, useBusy, useLoad } from '../components/ui'
import { startMeta } from './Questions'

export default function Blueprints() {
  const { data, error, reload } = useLoad<Blueprint[]>(() => rpc('list_blueprints'), [])
  if (error) return <Failed error={error} retry={reload} />
  if (!data) return <Loading />
  const del = async (b: Blueprint) => {
    if (!await ask('Xóa ma trận?', `${b.name}\nCác đề đã bốc từ ma trận này không bị ảnh hưởng.`, 'Xóa', true)) return
    try { await rpc('delete_blueprint', { p_id: b.id }); toast('Đã xóa ma trận'); reload() } catch (e) { toastError(e) }
  }
  return (
    <>
      <PageHead title="Ma trận đề" sub="Đặt số câu theo chủ đề, bài học và mức độ, rồi bốc đề từ ngân hàng câu hỏi"><Link className="btn primary" to="/ma-tran/moi"><Plus size={18} />Tạo ma trận</Link></PageHead>
      {!data.length ? <Empty title="Chưa có ma trận">Tạo ma trận một lần, sau đó bốc được nhiều đề khác nhau có cùng cấu trúc.</Empty> : (
        <div className="table panel"><table>
          <thead><tr><th>Ma trận</th><th className="num">Số câu</th><th className="num">Phút</th><th>{LEVELS.slice(1).join(' / ')}</th><th /></tr></thead>
          <tbody>{data.map((b) => { const t = totals(b); return (
            <tr key={b.id}><td><Link to={`/ma-tran/${b.id}`}><strong>{b.name}</strong></Link><small>{b.subject} {b.grade} · sửa {fmtTime(b.updated_at)}{!b.mine && ` · của ${b.owner}`}{b.mine && b.shared && ' · dùng chung'}</small></td>
              <td className="num">{t.n}</td><td className="num">{b.duration_min}</td><td className="nowrap">{t.levels.map((l) => Math.round(l.percent) + '%').join(' / ')}</td>
              <td className="row-actions"><Link className="btn" to={`/ma-tran/moi?tu=${b.id}`}><Copy size={17} />Nhân bản</Link><Link className="btn primary" to={`/de-thi/moi?matran=${b.id}`}><Dices size={17} />Bốc đề</Link>
                {b.mine && <button className="icon" aria-label={`Xóa ${b.name}`} title="Xóa" onClick={() => del(b)}><Trash2 size={17} /></button>}</td></tr>) })}</tbody>
        </table></div>)}
    </>
  )
}

export function BlueprintEditor() {
  const { id } = useParams(), from = useSearchParams()[0].get('tu')
  const { data, error, reload } = useLoad(async () => {
    const [cat, list] = await Promise.all([rpc<Catalog>('catalog'), id || from ? rpc<Blueprint[]>('list_blueprints') : []])
    const src = list.find((b) => b.id === +(id || from || 0))
    if ((id || from) && !src) throw new Error('Không tìm thấy ma trận.')
    return { cat, src, copy: !!from, key: `${id}|${from}` } // key đi cùng dữ liệu: chỉ dựng lại biểu mẫu khi dữ liệu mới đã về
  }, [id, from])
  if (error) return <Failed error={error} retry={reload} />
  if (!data) return <Loading />
  return <Form key={data.key} cat={data.cat} src={data.src} copy={data.copy} />
}

function Form({ cat, src, copy }: { cat: Catalog; src?: Blueprint; copy: boolean }) {
  const nav = useNavigate(), [busy, run] = useBusy(), own = !!src?.mine && !copy
  const [b, setB] = useState<Blueprint>(() => {
    if (src) return { ...src, id: own ? src.id : undefined, name: own ? src.name : `${src.name} (bản sao)`, shared: own && src.shared }
    const { subject_id, grade } = startMeta(cat)
    return { name: '', subject_id, grade, duration_min: 45, pts_mcq: 0.25, pts_tf: 1, pts_short: 0.5, items: [], shared: false }
  })
  const [tab, setTab] = useState<'n' | 'goal'>('n'), [pool, setPool] = useState<Pool | null>(null), [pick, setPick] = useState(false), saved = useRef(JSON.stringify(b))
  const set = (p: Partial<Blueprint>) => setB((x) => ({ ...x, ...p })), edit = (i: number, p: Partial<Item>) => set({ items: b.items.map((x, k) => (k === i ? { ...x, ...p } : x)) })
  useEffect(() => {
    let on = true; setPool(null)
    rpc<Pool>('question_pool', { p_subject: b.subject_id, p_grade: b.grade }).then((p) => { if (on) setPool(p) }, (e) => { if (on) toastError(e) })
    return () => { on = false }
  }, [b.subject_id, b.grade])
  // Nhắc khi đóng trang mà chưa lưu
  useEffect(() => {
    const f = (e: BeforeUnloadEvent) => { if (JSON.stringify(b) !== saved.current) e.preventDefault() }
    addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f)
  }, [b])

  const topics = cat.topics.filter((t) => t.subject_id === b.subject_id && t.grade === b.grade), t = totals(b)
  const lost = (i: Item) => (i.topic_id != null && !topics.some((x) => x.id === i.topic_id)) || (i.lesson_id != null && !cat.lessons.some((l) => l.id === i.lesson_id && l.topic_id === i.topic_id))
  const short = pool ? b.items.reduce((s, i) => s + QTYPES.reduce((a, q) => a + LV.filter((k) => cell(b.items, pool, i, q, k).short).length, 0), 0) : 0
  const scope = async (p: Partial<Blueprint>) => {
    if (b.items.length && !await ask('Đổi môn hoặc khối?', 'Các dòng của ma trận đang theo chủ đề của môn, khối cũ nên sẽ bị xóa.', 'Đổi', true)) return
    set({ ...p, items: [] })
  }
  const drop = async (g: { i: Item; at: number }[]) => {
    if (g.some(({ i }) => count(i) || i.goal.trim()) && !await ask('Bỏ chủ đề khỏi ma trận?', 'Số câu và yêu cầu cần đạt đã nhập ở các dòng của chủ đề này sẽ mất.', 'Bỏ', true)) return
    set({ items: b.items.filter((_, k) => !g.some((x) => x.at === k)) })
  }
  const store = async () => {
    // Dòng thêm sẵn mà không đặt số câu và không ghi yêu cầu thì bỏ, để ma trận gọn
    const items = b.items.filter((i) => count(i) || i.goal.trim())
    if (!items.length) throw new Error('Hãy đặt số câu cho ít nhất một dòng.')
    const next = { ...b, items }, r = await rpc('save_blueprint', { p_data: next })
    saved.current = JSON.stringify({ ...next, id: r.id }); setB({ ...next, id: r.id })
    return r.id as number
  }
  const save = () => run(async () => { const id = await store(); toast('Đã lưu ma trận'); nav(`/ma-tran/${id}`, { replace: true }) })
  const draw = () => run(async () => {
    if (!t.n) throw new Error('Ma trận chưa đặt số câu ở ô nào.')
    if (short && !await ask('Ngân hàng chưa đủ câu', `Có ${short} ô thiếu câu (tô đỏ). Đề sẽ có ít câu hơn ma trận, thầy cô có thể thêm câu sau.`, 'Vẫn bốc đề')) return
    const id = await store(); nav(`/ma-tran/${id}`, { replace: true }); nav(`/de-thi/moi?matran=${id}`)
  })
  const num = (l: string, k: 'duration_min' | 'pts_mcq' | 'pts_tf' | 'pts_short', step: number) =>
    <Field label={l}><input type="number" min={step} step={step} value={b[k]} onChange={(e) => set({ [k]: +e.target.value })} /></Field>

  return (
    <>
      <PageHead title={b.id ? 'Sửa ma trận đề' : 'Tạo ma trận đề'}><button className="btn" onClick={() => saveMatrix(b, cat).catch(toastError)} disabled={!b.items.length}><Download size={18} />Tải Excel</button>
        <button className="btn" disabled={busy} onClick={save}>Lưu ma trận</button><button className="btn primary" disabled={busy || !pool} onClick={draw}><Dices size={18} />Lưu và bốc đề</button></PageHead>
      {src && !src.mine && !copy && <p className="notice">Ma trận này của {src.owner}. Khi lưu, thầy cô sẽ có một bản riêng, bản gốc không đổi.</p>}
      <section className="panel bp-info">
        <Field label="Tên ma trận"><input value={b.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} placeholder="Kiểm tra giữa kì I" /></Field>
        <Field label="Môn"><select value={b.subject_id} onChange={(e) => scope({ subject_id: +e.target.value })}>{cat.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Khối"><select value={b.grade} onChange={(e) => scope({ grade: +e.target.value })}>{[10, 11, 12].map((g) => <option key={g}>{g}</option>)}</select></Field>
        {num('Phút làm bài', 'duration_min', 1)}{num('Điểm câu nhiều phương án', 'pts_mcq', 0.05)}{num('Điểm câu Đúng / Sai', 'pts_tf', 0.05)}{num('Điểm câu trả lời ngắn', 'pts_short', 0.05)}
        <label className="check"><input type="checkbox" checked={b.shared} onChange={(e) => set({ shared: e.target.checked })} />Cho giáo viên khác dùng chung</label>
      </section>
      <section className="panel">
        <div className="between"><div className="seg bp-tabs" role="radiogroup" aria-label="Bảng">{([['n', 'Ma trận số câu'], ['goal', 'Yêu cầu cần đạt']] as const).map(([k, l]) =>
          <label key={k} className={tab === k ? 'on' : ''}><input type="radio" name="tab" checked={tab === k} onChange={() => setTab(k)} />{l}</label>)}</div>
          {topics.length > 0 && <button className="btn primary" onClick={() => setPick(true)}><ListChecks size={18} />Chọn chủ đề, bài học</button>}</div>
        {!b.items.length ? <Empty title="Ma trận chưa có dòng nào">{topics.length ? 'Bấm “Chọn chủ đề, bài học”. Mỗi chủ đề có thể lấy câu từ cả chủ đề lớn, hoặc chi tiết từng bài.' : <>Môn và khối này chưa có chủ đề. Hãy thêm trong mục <Link to="/chu-de">Chủ đề</Link> trước.</>}</Empty> : <>
          {tab === 'n' && <p className="muted">Số nhỏ dưới mỗi ô là số câu còn dùng được trong ngân hàng.{short > 0 && <b className="warn"> {short} ô đang thiếu câu.</b>}</p>}
          <div className="table bp"><table>
            <thead><tr><th rowSpan={2}>TT</th><th rowSpan={2}>Chủ đề, bài học</th>{tab === 'n' ? QTYPES.map((q) => <th key={q} colSpan={3} className={'grp ' + q}>{TYPES[q].name}</th>) : <th rowSpan={2}>Yêu cầu cần đạt</th>}<th rowSpan={2} className="num">Số câu</th><th rowSpan={2} /></tr>
              <tr>{tab === 'n' && QTYPES.flatMap((q) => LV.map((k) => <th key={q + k} className={k ? '' : 'edge'}>{LEVELS[k + 1]}</th>))}</tr></thead>
            <tbody>{groupItems(b.items).map(([tid, g], no) => { const topic = topics.find((o) => o.id === tid)?.name; return <Fragment key={tid}>
              <tr className="bp-group"><td>{no + 1}</td><td><b>{topic ?? 'Chủ đề đã bị xóa'}</b></td>
                {tab === 'n' ? QTYPES.flatMap((q) => LV.map((k) => <td key={q + k} className={'mid' + (k ? '' : ' edge')}>{sum(g.map(({ i }) => i.n[q][k])) || ''}</td>)) : <td />}
                <td className="num"><b>{sum(g.map(({ i }) => count(i)))}</b></td><td><button className="icon" aria-label={`Bỏ chủ đề ${topic ?? ''}`} title="Bỏ cả chủ đề" onClick={() => drop(g)}><Trash2 size={16} /></button></td></tr>
              {g.map(({ i, at: x }) => <tr key={x}><td />
              <td className="bp-topic">{i.lesson_id == null ? <>Cả chủ đề <small>Lấy từ mọi bài, kể cả câu chưa xếp bài</small></> : cat.lessons.find((l) => l.id === i.lesson_id)?.name ?? 'Bài học'}
                {lost(i) && <small className="warn">Đã bị xóa khỏi danh mục, hãy bỏ dòng này</small>}</td>
              {tab === 'n' ? QTYPES.flatMap((q) => LV.map((k) => <Cell key={q + k} q={q} k={k} i={i} no={x + 1} info={pool && i.topic_id ? cell(b.items, pool, i, q, k) : null}
                set={(v) => edit(x, { n: { ...i.n, [q]: i.n[q].map((o, j) => (j === k ? v : o)) } })} />))
                : <td className="bp-goal"><textarea rows={3} maxLength={3000} aria-label={`Yêu cầu cần đạt dòng ${x + 1}`} placeholder={'Biết: …\nHiểu: …\nVận dụng: …'} value={i.goal} onChange={(e) => edit(x, { goal: e.target.value })} /></td>}
              <td className="num"><b>{count(i)}</b></td><td><button className="icon" aria-label={`Bỏ dòng ${x + 1}`} title="Bỏ dòng" onClick={() => set({ items: b.items.filter((_, k) => k !== x) })}><X size={16} /></button></td></tr>)}</Fragment> })}</tbody>
            {tab === 'n' && <tfoot><tr><td /><td>Tổng số câu</td>{QTYPES.flatMap((q) => LV.map((k) => <td key={q + k} className={'mid' + (k ? '' : ' edge')}>{t.col(q, k)}</td>))}<td className="num">{t.n}</td><td /></tr></tfoot>}
          </table></div>
          <div className="bp-sum">{t.levels.map((l, k) => <div key={k}><span>{LEVELS[k + 1]}</span><b>{Math.round(l.percent * 10) / 10}%</b><small>{l.n} câu, {fmtScore(l.points)} điểm</small></div>)}
            <div><span>Cả đề</span><b>{fmtScore(t.points)} điểm</b><small>{t.n} câu{t.n > 0 && Math.abs(t.points - 10) > 0.001 && '. Kết quả tự quy về thang 10'}</small></div></div></>}
      </section>
      {pick && <Picker cat={cat} topics={topics} b={b} pool={pool} onClose={() => setPick(false)} onDone={(items) => { set({ items }); setPick(false) }} />}
    </>
  )
}

/** Cây chủ đề và bài: chọn cả chủ đề lớn, hoặc từng bài trong chủ đề, hoặc kết hợp */
function Picker({ cat, topics, b, pool, onClose, onDone }: { cat: Catalog; topics: Topic[]; b: Blueprint; pool: Pool | null; onClose: () => void; onDone: (i: Item[]) => void }) {
  const [sel, setSel] = useState(() => new Set(b.items.map(itemKey)))
  const lessons = (t: number) => cat.lessons.filter((l) => l.topic_id === t), key = (topic_id: number, lesson_id: number | null = null) => itemKey({ topic_id, lesson_id })
  const flip = (keys: string[], v: boolean) => { const n = new Set(sel); keys.forEach((k) => (v ? n.add(k) : n.delete(k))); setSel(n) }
  const has = (t: number, l?: number) => sum((pool ?? []).filter((p) => p.topic_id === t && (l == null || p.lesson_id === l)).map((p) => p.n))
  const wide = topics.map((t) => key(t.id)), fine = topics.flatMap((t) => { const ls = lessons(t.id); return ls.length ? ls.map((l) => key(t.id, l.id)) : [key(t.id)] })
  const lose = b.items.filter((i) => !sel.has(itemKey(i)) && (count(i) || i.goal.trim())).length
  const done = () => {
    const kept = b.items.filter((i) => sel.has(itemKey(i))), old = new Set(kept.map(itemKey))
    const more = [...wide, ...topics.flatMap((t) => lessons(t.id).map((l) => key(t.id, l.id)))].filter((k) => sel.has(k) && !old.has(k)).map((k) => { const [t, l] = k.split('|'); return newItem(+t, +l || null) })
    if (kept.length + more.length > 100) return toastError('Ma trận tối đa 100 dòng.')
    onDone(sortItems([...kept, ...more], cat))
  }
  const box = (k: string, label: string, n: number, sub = false) => <label className={'check' + (sub ? ' sub' : '')} key={k}><input type="checkbox" checked={sel.has(k)} onChange={(e) => flip([k], e.target.checked)} /><span>{label} <small>{n} câu</small></span></label>
  return (
    <Modal title="Chọn chủ đề, bài học" onClose={onClose} footer={<><span className="muted">{sel.size} dòng{lose > 0 && <b className="warn">. {lose} dòng đã nhập số câu sẽ bị bỏ</b>}</span><button className="btn primary" onClick={done}>Đưa vào ma trận</button></>}>
      <div className="stack">
        <p className="muted">Chọn <b>Cả chủ đề</b> để bốc câu từ mọi bài, hoặc chọn từng bài để đặt số câu riêng. Có thể kết hợp cả hai.</p>
        <div className="actions"><button className="btn" onClick={() => setSel(new Set(wide))}>Mọi chủ đề lớn</button><button className="btn" onClick={() => setSel(new Set(fine))}>Chi tiết mọi bài</button><button className="btn link" onClick={() => setSel(new Set())}>Bỏ chọn hết</button></div>
        <ul className="rows tree">{topics.map((t) => { const ls = lessons(t.id), ks = ls.map((l) => key(t.id, l.id)), on = ks.length > 0 && ks.every((k) => sel.has(k)); return <li key={t.id}><div className="between"><b>{t.name}</b>
          {ks.length > 0 && <button className="btn link" onClick={() => flip(ks, !on)}>{on ? 'Bỏ các bài' : `Chọn cả ${ks.length} bài`}</button>}</div>
          {box(key(t.id), 'Cả chủ đề', has(t.id))}{ls.map((l) => box(key(t.id, l.id), l.name, has(t.id, l.id), true))}{!ls.length && <small>Chưa có bài học. Thêm trong mục Chủ đề nếu muốn chia chi tiết.</small>}</li> })}</ul>
      </div>
    </Modal>
  )
}

function Cell({ q, k, i, no, info, set }: { q: QType; k: number; i: Item; no: number; info: { have: number; short: boolean } | null; set: (v: number) => void }) {
  return <td className={'mid' + (k ? '' : ' edge') + (info?.short ? ' lack' : '')}><input inputMode="numeric" aria-label={`Dòng ${no}, ${TYPES[q].name}, ${LEVELS[k + 1]}`} aria-invalid={info?.short} value={i.n[q][k] || ''} placeholder="0"
    onChange={(e) => set(Math.min(50, +e.target.value.replace(/\D/g, '').slice(0, 2)))} onFocus={(e) => e.target.select()} /><small>{info ? info.have : ' '}</small></td>
}
