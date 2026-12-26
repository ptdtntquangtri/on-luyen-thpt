// Ra đề nhanh từ một tệp PDF chưa có đáp án: tự cắt từng câu thành ảnh, giáo viên nhập đáp án rồi tạo đề
import { useEffect, useMemo, useRef, useState, type PointerEvent as PE } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileText, FileUp, Trash2 } from 'lucide-react'
import { rpc, type Catalog, type QType } from '../lib/api'
import type { PdfPage } from '../lib/pdf'
import { before, colOf, cuts, gaps, guess, quick, textOf, type Cut, type Mark } from '../lib/pdfcut'
import { ABC, QTYPES, TYPES } from '../lib/util'
import { ask, Empty, Failed, Field, Loading, PageHead, toast, toastError, useBusy, useLoad } from '../components/ui'
import { MetaFields, saveMeta, startMeta, type Meta } from './Questions'

type Key = number | (boolean | null)[] | string | null
interface Row { cut: Cut; type: QType; no: number; idx: number }
const answered = (t: QType, a: Key | undefined) => (t === 'mcq' ? typeof a === 'number' : t === 'tf' ? Array.isArray(a) && a.length === 4 && a.every((x) => x != null) : typeof a === 'string' && a.split('|').some((x) => x.trim()))
const KIND = { q: 'Đầu một câu', stop: 'Phần bỏ đi', lead: 'Dữ kiện chung' }

export default function PdfExam() {
  const cat = useLoad<Catalog>(() => rpc('catalog'), [])
  if (cat.error) return <Failed error={cat.error} retry={cat.reload} />
  return cat.data ? <Work cat={cat.data} /> : <Loading />
}

function Work({ cat }: { cat: Catalog }) {
  const nav = useNavigate(), [busy, run] = useBusy(), [reading, setReading] = useState(''), [step, setStep] = useState(0)
  const [pages, setPages] = useState<PdfPage[]>([]), [marks, setMarks] = useState<Mark[]>([]), [hasText, setHasText] = useState(true), [file, setFile] = useState('')
  const [types, setTypes] = useState<Record<number, QType>>({}), [keys, setKeys] = useState<Record<string, Key>>({}), [levels, setLevels] = useState<Record<number, number>>({}), [fast, setFast] = useState<Record<string, string>>({})
  const [meta, setMeta] = useState<Meta>(() => ({ ...startMeta(cat), level: 1 }))
  const math = cat.subjects.find((s) => s.id === meta.subject_id)?.name === 'Toán'
  const [e, setE] = useState({ title: '', duration_min: 50, class_ids: [] as number[], shuffle_questions: true, guard: true }), [pts, setPts] = useState<Record<QType, number> | null>(null)
  const point = pts ?? { mcq: 0.25, tf: 1, short: math ? 0.5 : 0.25 }
  const ids = useRef(new Map<number, number>()), exam = useRef<number | null>(null), made = useRef(false) // câu, đề đã lưu: bấm lại sau khi mất mạng không tạo trùng

  const rows: Row[] = useMemo(() => {
    const n = { mcq: 0, tf: 0, short: 0 }
    return cuts(pages, marks).map((cut, idx) => { const type = types[cut.mark.id] ?? cut.type; return { cut, type, no: ++n[type], idx } })
  }, [pages, marks, types])
  const keyOf = (r: Row) => `${r.cut.mark.id}|${r.type}`, miss = rows.filter((r) => !answered(r.type, keys[keyOf(r)]))
  const images = useCrops(pages, rows, step > 0)

  useEffect(() => {
    if (!pages.length) return
    const stay = (x: BeforeUnloadEvent) => { if (!made.current) x.preventDefault() }
    addEventListener('beforeunload', stay); return () => removeEventListener('beforeunload', stay)
  }, [pages])

  const open = async (f: File) => {
    if (Object.keys(keys).length && !await ask('Đổi sang tệp khác?', 'Các vết cắt và đáp án đang nhập cho tệp hiện tại sẽ mất.', 'Đổi tệp', true)) return
    setReading('Đang mở tệp')
    try {
      const { readPdf } = await import('../lib/pdf'), d = await readPdf(f, setReading)
      setPages(d.pages); setMarks(d.marks); setHasText(d.hasText); setFile(f.name); setTypes({}); setKeys({}); setLevels({}); setFast({}); setStep(0); ids.current.clear(); exam.current = null
      setE((x) => ({ ...x, title: f.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 200) }))
      const n = d.marks.filter((m) => m.kind === 'q').length
      if (n) toast(`Đã nhận ra ${n} câu`)
    } catch (x) { toastError(x) } finally { setReading('') }
  }

  const save = (go: boolean) => run(async () => {
    if (!e.title.trim()) throw new Error('Chưa nhập tên đề thi.')
    if (miss.length) throw new Error(`Còn ${miss.length} câu chưa có đáp án.`)
    if (rows.some((r) => !images[r.cut.mark.id])) throw new Error('Có câu chưa cắt được ảnh. Hãy kiểm tra lại vết cắt.')
    saveMeta(meta)
    const list = rows.map((r) => {
      const a = keys[keyOf(r)], id = r.cut.mark.id
      return { id, row: { ...(ids.current.has(id) ? { id: ids.current.get(id) } : {}), type: r.type, pic: true, image: images[id]!, options: r.type === 'mcq' ? ['A', 'B', 'C', 'D'] : r.type === 'tf' ? ['a', 'b', 'c', 'd'] : [],
        answer: r.type === 'short' ? (a as string).split('|').map((x) => x.trim()).filter(Boolean) : a, explanation: '', content: r.cut.text.replace(/\$/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, 2000) || `${TYPES[r.type].short}, câu ${r.no} (${e.title.trim()})`,
        subject_id: meta.subject_id, grade: meta.grade, topic_id: meta.topic_id, lesson_id: meta.lesson_id, shared: meta.shared, level: levels[id] ?? meta.level } }
    })
    for (let done = 0; done < list.length;) {
      let n = 0, size = 0
      while (done + n < list.length && n < 20 && (n === 0 || size + list[done + n].row.image.length < 1.5e6)) size += list[done + n++].row.image.length
      const part = list.slice(done, done + n), r = await rpc<{ ids: number[] }>('save_questions', { p_rows: part.map((x) => x.row) })
      part.forEach((x, i) => ids.current.set(x.id, r.ids[i])); done += n
    }
    const r = await rpc('save_exam', { p_data: { ...(exam.current ? { id: exam.current } : {}), ...e, title: e.title.trim(), description: '', kind: 'test', subject_id: meta.subject_id, grade: meta.grade, opens_at: null, closes_at: null, max_attempts: 1, show_result: 'review_after_close', max_leaves: 3,
      shuffle_options: false, pts_mcq: point.mcq, pts_tf: point.tf, pts_short: point.short, question_ids: QTYPES.flatMap((t) => rows.filter((x) => x.type === t)).map((x) => ids.current.get(x.cut.mark.id)) } })
    exam.current = r.id
    if (go) await rpc('set_exam_status', { p_id: r.id, p_status: 'open' })
    made.current = true
    toast(go ? 'Đã tạo và mở đề' : 'Đã lưu đề ở dạng bản nháp'); nav(`/de-thi/${r.id}`, { replace: true })
  })

  const total = rows.reduce((s, r) => s + point[r.type], 0)
  const picker = <label className={'btn' + (pages.length ? '' : ' primary')}><FileUp size={17} />{pages.length ? 'Chọn tệp khác' : 'Chọn tệp PDF'}<input type="file" hidden accept=".pdf,application/pdf" disabled={!!reading || busy} onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ''; if (f) open(f) }} /></label>
  return (
    <>
      <PageHead title="Ra đề từ PDF" sub={file && !reading ? `${file}: ${pages.length} trang, ${rows.length} câu` : 'Đưa đề PDF lên, web cắt từng câu thành ảnh, thầy cô chỉ cần nhập đáp án.'}><button className="btn" onClick={() => nav('/de-thi')}>Hủy</button>{pages.length > 0 && picker}</PageHead>
      {reading ? <section className="panel"><Loading /><p className="pdf-wait">{reading}</p></section> : !pages.length ? (
        <section className="panel"><div className="drop" onDragOver={(x) => x.preventDefault()} onDrop={(x) => { x.preventDefault(); const f = x.dataTransfer.files[0]; if (f) open(f) }}>
          <FileText size={32} /><p>Kéo tệp PDF vào đây, hoặc</p>{picker}<small>Tối đa 40 trang. Tệp được xử lý ngay trên máy của thầy cô.</small></div>
          <ul className="plain pdf-tips"><li>Đề có dòng <b>Câu 1.</b>, <b>Câu 2.</b> được cắt tự động, kể cả đề chia hai cột hoặc câu nằm vắt qua hai trang.</li>
            <li>Đề quét từ giấy (cả trang là một ảnh) không đọc được chữ: thầy cô bấm vào đầu từng câu để cắt.</li><li>Nên dùng tệp chưa có đáp án và lời giải, vì học sinh nhìn thấy đúng phần được cắt.</li></ul></section>
      ) : <>
        <div className="tabs" role="tablist">{['1. Kiểm tra vết cắt', `2. Nhập đáp án (${rows.length - miss.length}/${rows.length})`, '3. Tạo đề'].map((t, i) => <button key={i} role="tab" aria-selected={step === i} disabled={i > 0 && !rows.length} onClick={() => setStep(i)}>{t}</button>)}</div>

        {step === 0 && <Cutter pages={pages} marks={marks} rows={rows} hasText={hasText} setMarks={setMarks} setPages={setPages} next={() => setStep(1)} />}

        {step === 1 && <div className="narrow stack">
          <section className="panel stack"><div><h2>Nhập nhanh</h2><p className="muted">Gõ hoặc dán cả dãy đáp án theo thứ tự câu, hoặc chọn từng câu bên dưới.</p></div>
            {QTYPES.filter((t) => rows.some((r) => r.type === t)).map((t) => { const list = rows.filter((r) => r.type === t)
              return <Field key={t} label={`${TYPES[t].short}: ${TYPES[t].name} (${list.length} câu)`} hint={t === 'mcq' ? 'Ví dụ: ABCDA BDCAA, hoặc 1A 2C 3D' : t === 'tf' ? 'Mỗi câu bốn chữ Đ hoặc S, ví dụ: ĐSĐS ĐĐSS' : 'Các câu cách nhau bằng dấu chấm phẩy, ví dụ: 2,5; 12; -3'}>
                <input value={fast[t] ?? ''} autoComplete="off" spellCheck={false} onChange={(x) => {
                  const m = quick(t, x.target.value); setFast({ ...fast, [t]: x.target.value })
                  setKeys((k) => ({ ...k, ...Object.fromEntries([...m].filter(([i]) => list[i]).map(([i, v]) => [keyOf(list[i]), t === 'short' ? v[0] : v])) }))
                }} /></Field> })}
          </section>
          {QTYPES.map((t) => rows.some((r) => r.type === t) && <section key={t} className="stack"><h2>{TYPES[t].part}</h2>{rows.filter((r) => r.type === t).map((r) => {
            const id = r.cut.mark.id, k = keyOf(r), a = keys[k], put = (v: Key) => setKeys((x) => ({ ...x, [k]: v })), img = images[id]
            return <article key={id} id={`cau-${id}`} className={'q' + (answered(t, a) ? '' : ' todo')}>
              <div className="q-head"><strong>Câu {r.no}</strong><div className="pdf-set">
                <select aria-label={`Dạng câu ${r.no}`} value={t} onChange={(x) => setTypes({ ...types, [id]: x.target.value as QType })}>{QTYPES.map((y) => <option key={y} value={y}>{TYPES[y].name}</option>)}</select>
                <select aria-label={`Mức độ câu ${r.no}`} value={levels[id] ?? meta.level} onChange={(x) => setLevels({ ...levels, [id]: +x.target.value })}><option value={1}>Biết</option><option value={2}>Hiểu</option><option value={3}>Vận dụng</option></select></div></div>
              {img ? <div className="q-pic"><img src={img} alt={`Ảnh câu ${r.no}`} onLoad={(x) => { x.currentTarget.style.width = x.currentTarget.naturalWidth / 1.5 + 'px' }} /></div> : img === null ? <p className="error">Vùng cắt này trống. Hãy xem lại vết cắt.</p> : <Loading />}
              {t === 'mcq' && <div className="pdf-key" role="radiogroup" aria-label={`Đáp án câu ${r.no}`}><span>Đáp án</span>{[0, 1, 2, 3].map((i) => <label key={i} className={'bubble' + (a === i ? ' on' : '')}><input type="radio" name={k} checked={a === i} onChange={() => put(i)} aria-label={ABC[i]} />{ABC[i]}</label>)}</div>}
              {t === 'tf' && <div className="pdf-tf">{[0, 1, 2, 3].map((i) => <div key={i} role="radiogroup" aria-label={`Câu ${r.no}, ý ${'abcd'[i]}`}><b>{'abcd'[i]})</b><div className="tf-pick">{[true, false].map((v) => { const on = (a as any[])?.[i] === v
                return <label key={String(v)} className={'pill' + (on ? ' on' : '')}><input type="radio" name={k + i} checked={on} onChange={() => put([0, 1, 2, 3].map((j) => (j === i ? v : (a as any[])?.[j] ?? null)))} />{v ? 'Đúng' : 'Sai'}</label> })}</div></div>)}</div>}
              {t === 'short' && <label className="pdf-key"><span>Đáp án</span><input value={(a as string) ?? ''} placeholder="Ví dụ: 2,5" title="Nhiều cách viết đúng thì ngăn bằng dấu |" onChange={(x) => put(x.target.value)} /></label>}
            </article> })}</section>)}
          <div className="pdf-foot">{miss.length ? <><span>Còn {miss.length} câu chưa có đáp án</span><button className="btn" onClick={() => document.getElementById(`cau-${[...miss].sort((x, y) => QTYPES.indexOf(x.type) - QTYPES.indexOf(y.type) || x.no - y.no)[0].cut.mark.id}`)?.scrollIntoView({ block: 'center' })}>Đến câu còn thiếu</button></> : <span>Đã đủ đáp án</span>}
            <button className="btn primary" onClick={() => setStep(2)}>Tiếp tục</button></div>
        </div>}

        {step === 2 && <section className="panel stack narrow">
          <h2>Thông tin đề</h2>
          <Field label="Tên đề thi"><input value={e.title} maxLength={200} onChange={(x) => setE({ ...e, title: x.target.value })} /></Field>
          <MetaFields cat={cat} v={meta} set={(p) => setMeta({ ...meta, ...p } as Meta)} topicLabel="Chủ đề (không bắt buộc)" topicHint="Các câu cũng được lưu vào ngân hàng câu hỏi" levelLabel="Mức độ mặc định" />
          <fieldset><legend>Lớp được làm {e.class_ids.length ? '' : '(chưa chọn: mọi học sinh có mã đều vào được)'}</legend><div className="chips">{cat.classes.map((c) => <label key={c.id} className={'chip' + (e.class_ids.includes(c.id) ? ' on' : '')}><input type="checkbox" checked={e.class_ids.includes(c.id)}
            onChange={() => setE({ ...e, class_ids: e.class_ids.includes(c.id) ? e.class_ids.filter((x) => x !== c.id) : [...e.class_ids, c.id] })} />{c.name}</label>)}</div></fieldset>
          <div className="grid2"><Field label="Thời gian làm (phút)"><input type="number" min={1} max={300} value={e.duration_min} onChange={(x) => setE({ ...e, duration_min: +x.target.value })} /></Field></div>
          <div className="grid3">{QTYPES.map((t) => <Field key={t} label={`Điểm câu ${TYPES[t].name.toLowerCase()}`}><input type="number" min={0.05} step={0.05} value={point[t]} onChange={(x) => setPts({ ...point, [t]: +x.target.value })} /></Field>)}</div>
          <p className="muted">{QTYPES.map((t) => [rows.filter((r) => r.type === t).length, TYPES[t].name.toLowerCase()] as const).filter(([n]) => n).map(([n, t]) => `${n} câu ${t}`).join(', ')}. Tổng {total.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} điểm{Math.abs(total - 10) > 0.001 && ', kết quả tự quy về thang 10'}.</p>
          <label className="check"><input type="checkbox" checked={e.shuffle_questions} onChange={(x) => setE({ ...e, shuffle_questions: x.target.checked })} />Trộn thứ tự câu trong từng phần</label>
          <label className="check"><input type="checkbox" checked={e.guard} onChange={(x) => setE({ ...e, guard: x.target.checked })} />Giám sát màn hình làm bài, đến lần rời thứ 3 thì thu bài</label>
          <small>Phương án A, B, C, D nằm trong ảnh nên giữ nguyên thứ tự như đề gốc. Giờ mở, giờ đóng và các cài đặt khác chỉnh được trong phần Sửa đề.</small>
          {miss.length > 0 && <p className="notice">Còn {miss.length} câu chưa có đáp án. <button className="btn link" onClick={() => setStep(1)}>Nhập tiếp</button></p>}
          <div className="actions"><button className="btn primary" disabled={busy || miss.length > 0} onClick={() => save(true)}>{busy ? 'Đang lưu…' : 'Tạo và mở đề'}</button><button className="btn" disabled={busy || miss.length > 0} onClick={() => save(false)}>Lưu bản nháp</button></div>
        </section>}
      </>}
    </>
  )
}

/** Cắt ảnh lần lượt để trang không bị đứng; vết cắt không đổi thì dùng lại ảnh cũ. undefined: đang cắt, null: vùng trống */
function useCrops(pages: PdfPage[], rows: Row[], on: boolean) {
  const [out, setOut] = useState<Record<number, string | null>>({}), have = useRef(new Map<number, string>())
  useEffect(() => { have.current.clear(); setOut({}) }, [pages])
  useEffect(() => {
    if (!on) return
    let stop = false
    ;(async () => {
      const { cropCut } = await import('../lib/pdf')
      for (const { cut } of rows) {
        const id = cut.mark.id, sig = JSON.stringify(cut.parts)
        if (have.current.get(id) === sig) continue
        await new Promise((r) => setTimeout(r)); if (stop) return
        let url: string | null = null
        try { url = cropCut(pages, cut) } catch (e) { toastError(e) }
        have.current.set(id, sig); setOut((x) => ({ ...x, [id]: url }))
      }
    })().catch(toastError)
    return () => { stop = true }
  }, [pages, rows, on])
  return out
}

function Cutter({ pages, marks, rows, hasText, setMarks, setPages, next }: { pages: PdfPage[]; marks: Mark[]; rows: Row[]; hasText: boolean; setMarks: (f: (m: Mark[]) => Mark[]) => void; setPages: (p: PdfPage[]) => void; next: () => void }) {
  const [add, setAdd] = useState<Mark['kind']>('q'), warn = gaps(marks), name = new Map(rows.map((r) => [r.cut.mark.id, `${TYPES[r.type].short} · Câu ${r.no}`]))
  /** Sắp lại theo thứ tự đọc; vết tự thêm thì đoán dạng câu theo chữ trong vùng, không có chữ thì theo câu liền trước */
  const tidy = (list: Mark[]) => {
    const s = [...list].sort(before)
    return s.map((m, i) => (m.kind === 'q' && !m.type ? { ...m, type: guess(textOf(pages, m, s[i + 1]), hasText ? undefined : s.slice(0, i).reverse().find((x) => x.kind === 'q')?.type) } : m))
  }
  const put = async (page: number, x: number, y: number) => {
    const { snap } = await import('../lib/pdf'), col = colOf(pages[page], x)
    setMarks((m) => tidy([...m, { id: Math.max(0, ...m.map((k) => k.id)) + 1, kind: add, page, col, y: snap(pages[page], col, y), ...(add === 'lead' ? { n: 2 } : {}) }]))
  }
  const edit = (id: number, p: Partial<Mark>) => setMarks((m) => tidy(m.map((x) => (x.id === id ? { ...x, ...p } : x))))
  // Đổi số cột của một trang: bỏ các vết cắt cũ ở cột phải về đúng cột theo cách chia mới
  const columns = (i: number) => {
    const p = pages[i], two = p.cols === 1
    setPages(pages.map((x, k) => (k === i ? { ...x, cols: two ? 2 : 1, mid: two ? x.w / 2 : x.mid } : x)))
    setMarks((m) => m.map((x) => (x.page === i ? { ...x, col: two && x.label && x.label.seg.x > p.w / 2 ? 1 : 0 } : x)).sort(before))
  }
  return <>
    {!rows.length && <p className="notice"><b>{hasText ? 'Không thấy dòng nào bắt đầu bằng “Câu 1.”, “Câu 2.”.' : 'Đề này là ảnh quét nên web không đọc được chữ.'}</b> Hãy bấm vào ngay phía trên dòng đầu của từng câu để cắt.</p>}
    {warn.length > 0 && <p className="notice">Số câu trong tệp bị nhảy: {warn.join('; ')}. Nếu thiếu câu, hãy bấm vào đầu câu đó để thêm vết cắt.</p>}
    <div className="pdf-tools"><span>Bấm vào trang để thêm:</span><div className="seg" role="radiogroup" aria-label="Loại vết cắt">{(['q', 'lead', 'stop'] as const).map((k) => <label key={k} className={add === k ? 'on' : ''}><input type="radio" name="add" checked={add === k} onChange={() => setAdd(k)} />{KIND[k]}</label>)}</div>
      <button className="btn primary" disabled={!rows.length} onClick={next}>Cắt {rows.length} câu</button></div>
    <p className="muted pdf-hint">Mỗi câu kéo dài từ vết cắt của nó tới vết cắt kế tiếp. Kéo nhãn để dời, bấm thùng rác để bỏ. {add === 'lead' ? 'Dữ kiện chung được ghép vào đầu các câu ngay sau nó.' : add === 'stop' ? 'Phần bỏ đi: tiêu đề, bảng, ghi chú không thuộc câu nào.' : ''}</p>
    {!pages.length && <Empty title="Chưa có trang nào" />}
    <div className="pdf-pages">{pages.map((p, i) => <PageView key={i} p={p} i={i} marks={marks.filter((m) => m.page === i)} name={name} onAdd={(x, y) => put(i, x, y).catch(toastError)} onEdit={edit} onDel={(id) => setMarks((m) => m.filter((x) => x.id !== id))} onCols={() => columns(i)} />)}</div>
  </>
}

function PageView({ p, i, marks, name, onAdd, onEdit, onDel, onCols }: { p: PdfPage; i: number; marks: Mark[]; name: Map<number, string>; onAdd: (x: number, y: number) => void; onEdit: (id: number, p: Partial<Mark>) => void; onDel: (id: number) => void; onCols: () => void }) {
  const box = useRef<HTMLDivElement>(null), [drag, setDrag] = useState<{ id: number; y: number } | null>(null)
  useEffect(() => { const b = box.current!; p.canvas.className = 'pdf-canvas'; b.prepend(p.canvas); return () => p.canvas.remove() }, [p.canvas])
  const at = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * p.w, y: Math.min(p.h - 2, Math.max(0, (e.clientY - r.top) / r.height * p.h)) } }
  const drop = async (m: Mark, y: number) => { const { snap } = await import('../lib/pdf'); onEdit(m.id, { y: snap(p, m.col, y, 4) }); setDrag(null) }
  const grab = (m: Mark) => ({
    onPointerDown: (e: PE<HTMLElement>) => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id: m.id, y: m.y }) },
    onPointerMove: (e: PE<HTMLElement>) => { if (drag?.id === m.id) setDrag({ id: m.id, y: at(e).y }) },
    onPointerUp: () => { if (drag?.id === m.id) { if (Math.abs(drag.y - m.y) > 1) drop(m, drag.y); else setDrag(null) } },
    onPointerCancel: () => setDrag(null),
  })
  return <section className="pdf-page"><div className="between"><b>Trang {i + 1}</b><label className="check"><input type="checkbox" checked={p.cols === 2} onChange={onCols} />Trang chia hai cột</label></div>
    <div className="pdf-sheet" ref={box} onClick={(e) => { if (!(e.target as HTMLElement).closest('.pdf-mark')) { const a = at(e); onAdd(a.x, a.y) } }}>
      {p.cols === 2 && <i className="pdf-mid" style={{ left: p.mid / p.w * 100 + '%' }} />}
      {marks.map((m) => { const y = drag?.id === m.id ? drag.y : m.y, l = m.col ? p.mid / p.w * 100 : 0, w = p.cols === 2 ? (m.col ? 100 - l : p.mid / p.w * 100) : 100, label = name.get(m.id) ?? KIND[m.kind]
        return <div key={m.id} className={'pdf-mark at-' + m.kind} style={{ top: y / p.h * 100 + '%', left: l + '%', width: w + '%' }}>
          <span><button className="pdf-grip" aria-label={`${label}: kéo, hoặc dùng phím mũi tên lên xuống để dời`} {...grab(m)} onKeyDown={(e) => { const d = e.key === 'ArrowUp' ? -3 : e.key === 'ArrowDown' ? 3 : 0; if (d) { e.preventDefault(); onEdit(m.id, { y: Math.min(p.h - 2, Math.max(0, m.y + d)) }) } else if (e.key === 'Delete') onDel(m.id) }}>{label}</button>
            {m.kind === 'lead' && <select aria-label="Dùng cho mấy câu" value={m.n} onChange={(e) => onEdit(m.id, { n: +e.target.value })}>{Array.from({ length: 14 }, (_, k) => k + 1).map((n) => <option key={n} value={n}>{n} câu sau</option>)}</select>}
            <button aria-label={`Bỏ vết cắt ${label}`} title="Bỏ vết cắt" onClick={() => onDel(m.id)}><Trash2 size={14} /></button></span></div> })}
    </div></section>
}
