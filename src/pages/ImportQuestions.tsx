import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Download, FileSpreadsheet, FileText, FileUp } from 'lucide-react'
import { rpc, type Catalog, type Question } from '../lib/api'
import { readDocx, writeDocx } from '../lib/docx'
import { EXCEL_HEAD, EXCEL_SAMPLE, lessonKey, parseQuestions, parseSheet, sameName, type Parsed } from '../lib/parse'
import { LEVELS, readSheetRaw, saveBlob, saveExcel, shrinkImage } from '../lib/util'
import { Field, Modal, toast, toastError, useBusy } from '../components/ui'
import { QuestionCard } from '../components/question'
import { asKey, MetaFields, startMeta, saveMeta, type Meta } from './Questions'

const SAMPLE = `Chủ đề: Phương trình
Bài học: Phương trình bậc nhất
Câu 1. [Biết] Nghiệm của phương trình $2x - 6 = 0$ là
A. $x = 2$
B. $x = 3$
C. $x = 6$
D. $x = -3$
Đáp án: B
Lời giải: $2x = 6$ nên $x = 3$.

Chủ đề: Hàm số
Bài học: Hàm số bậc hai
Câu 2. [Hiểu] Cho hàm số $y = x^2$. Xét tính đúng sai:
a) Đồ thị là một parabol.
b) Hàm số đồng biến trên $\\mathbb{R}$.
c) Hàm số có giá trị nhỏ nhất bằng $0$.
d) Đồ thị đi qua điểm $(1; 2)$.
Đáp án: Đ S Đ S

Câu 3. Tính $\\dfrac{5}{2}$ dưới dạng số thập phân.
Đáp án: 2,5`

type Src = 'word' | 'excel' | 'text'
const SRC: [Src, string][] = [['word', 'Tệp Word'], ['excel', 'Tệp Excel'], ['text', 'Dán văn bản']]
const sig = (q: Parsed) => `${q.no}|${q.type}|${q.content}`

export default function ImportQuestions({ cat, onClose, onSaved }: { cat: Catalog; onClose: () => void; onSaved: () => void }) {
  const [src, setSrc] = useState<Src>('word'), [busy, run] = useBusy(), [reading, setReading] = useState(false)
  const [text, setText] = useState(''), [images, setImages] = useState<Blob[]>([]), [sheet, setSheet] = useState<Parsed[]>([]), [file, setFile] = useState('')
  const [meta, setMeta] = useState<Meta>(() => startMeta(cat)), [map, setMap] = useState<Record<string, string>>({}), [lessonMap, setLessonMap] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<Set<string>>(new Set()), [onlyBad, setOnlyBad] = useState(false)
  const [urls, setUrls] = useState<Record<string, string | null>>({}), jobs = useRef(new Set<string>())

  const later = useDeferredValue(text) // gõ sửa đề dài vẫn mượt
  const parsed = useMemo(() => (src === 'excel' ? sheet : parseQuestions(later)), [src, sheet, later])
  const topics = cat.topics.filter((t) => t.subject_id === meta.subject_id && t.grade === meta.grade)

  // Chủ đề ghi trong tệp -> chủ đề có sẵn (so tên, bỏ qua hoa thường) hoặc tạo mới; người dùng đổi được
  const names = [...new Map(parsed.filter((q) => q.topic).map((q) => [sameName(q.topic), q.topic])).entries()]
  const target = (key: string) => map[key] ?? String(topics.find((t) => sameName(t.name) === key)?.id ?? 'new')
  // Bài học ghi trong tệp, gom theo chủ đề. Khóa '' là chủ đề mặc định, hoặc câu không ghi bài
  const groups = new Map<string, { name: string; n: number; lessons: Map<string, { name: string; n: number }> }>()
  for (const q of parsed) {
    const tk = sameName(q.topic), lk = lessonKey(q.lesson), g = groups.get(tk) ?? { name: q.topic, n: 0, lessons: new Map() }, l = g.lessons.get(lk) ?? { name: q.lesson, n: 0 }
    g.n++; l.n++; g.lessons.set(lk, l); groups.set(tk, g)
  }
  const topicOf = (tk: string) => (tk ? target(tk) : String(meta.topic_id ?? '')), inTopic = (t: string) => cat.lessons.filter((l) => String(l.topic_id) === t)
  const lessonOf = (tk: string, lk: string) => lessonMap[`${tk}|${topicOf(tk)}|${lk}`] ?? (lk ? String(inTopic(topicOf(tk)).find((l) => lessonKey(l.name) === lk)?.id ?? 'new') : tk ? '' : String(meta.lesson_id ?? ''))
  const place = (q: Parsed) => {
    const tk = sameName(q.topic), lk = lessonKey(q.lesson), t = topicOf(tk), l = lessonOf(tk, lk), name = groups.get(tk)?.lessons.get(lk)?.name ?? q.lesson
    return { t, l, lesson: l === 'new' ? name : cat.lessons.find((x) => String(x.id) === l)?.name ?? '', name }
  }
  const imgKey = (q: Parsed) => q.imgs.join(',')
  const rows = parsed.map((q) => {
    const k = imgKey(q), lost = k && src !== 'excel' && (q.imgs.some((n) => !images[n - 1]) || urls[k] === null)
    return { q, error: q.error ?? (lost ? 'Hình của câu này không đọc được' : !q.topic && !meta.topic_id ? 'Chưa có chủ đề. Hãy chọn “Chủ đề mặc định”' : undefined) }
  })
  const good = rows.filter((r) => !r.error && !saved.has(sig(r.q))), bad = rows.filter((r) => r.error)

  // Thu nhỏ hình; câu có nhiều hình thì ghép thành một
  useEffect(() => {
    for (const q of parsed) {
      const k = imgKey(q)
      if (!k || jobs.current.has(k) || q.imgs.some((n) => !images[n - 1])) continue
      jobs.current.add(k)
      const batch = images
      shrinkImage(q.imgs.map((n) => images[n - 1])).then((u) => u, () => null).then((u) => { if (batch === imagesRef.current) setUrls((x) => ({ ...x, [k]: u })) })
    }
  }, [parsed, images])
  const imagesRef = useRef(images); imagesRef.current = images
  const waiting = good.some(({ q }) => imgKey(q) && urls[imgKey(q)] === undefined)

  const reset = () => { setText(''); setSheet([]); setImages([]); setUrls({}); jobs.current.clear(); setMap({}); setLessonMap({}); setSaved(new Set()); setFile(''); setOnlyBad(false) }
  const open = async (f: File) => {
    setReading(true)
    try {
      if (src === 'excel') {
        if (!/\.xlsx$/i.test(f.name)) throw new Error('Hãy chọn tệp Excel dạng .xlsx.')
        const q = parseSheet(await readSheetRaw(f)); reset(); setSheet(q)
        if (!q.length) toastError('Tệp chưa có câu hỏi nào dưới dòng tiêu đề.')
      } else {
        const d = await readDocx(f); reset(); setImages(d.images); setText(d.text)
        if (!parseQuestions(d.text).length) toastError('Không thấy câu nào bắt đầu bằng “Câu 1.”, “Câu 2.”. Hãy sửa trong ô nội dung.')
      }
      setFile(f.name)
    } catch (e) { toastError(e) } finally { setReading(false) }
  }

  const save = () => run(async () => {
    saveMeta(meta)
    const list = good.map(({ q }) => {
      const { t: to, l, name } = place(q)
      return { q, row: { type: q.type, content: q.content, options: q.options, answer: q.answer, explanation: q.explanation, image: urls[imgKey(q)] ?? null, subject_id: meta.subject_id, grade: meta.grade,
        shared: meta.shared, level: q.level ?? meta.level, ...(to === 'new' ? { topic: q.topic } : { topic_id: Number(to) }), ...(l === 'new' ? { lesson_name: name } : { lesson_id: Number(l) || null }) } satisfies Partial<Question> & { lesson_name?: string } }
    })
    let done = 0
    try {
      while (done < list.length) {
        // Mỗi lần gửi tối đa 20 câu và khoảng 1,5 MB; mỗi lần là một giao dịch trọn vẹn
        let n = 0, size = 0
        while (done + n < list.length && n < 20 && (n === 0 || size + (list[done + n].row.image?.length ?? 0) < 1.5e6)) size += list[done + n++].row.image?.length ?? 0
        const part = list.slice(done, done + n)
        try { await rpc('save_questions', { p_rows: part.map((x) => x.row) }) } catch (e) {
          throw new Error((e as Error).message.replace(/^Câu (\d+):/, (_, i) => `Câu ${part[i - 1]?.q.no}:`))
        }
        done += n
        setSaved((s) => new Set([...s, ...part.map((x) => sig(x.q))]))
      }
    } catch (e) {
      if (done) { onSaved(); throw new Error(`${(e as Error).message} Đã lưu ${done} câu; bấm nhập lần nữa để lưu các câu còn lại.`) }
      throw e
    }
    toast(`Đã nhập ${done} câu vào ngân hàng`); onSaved()
    if (!bad.length) onClose()
  })

  // Mỗi bài trong tệp đưa vào bài có sẵn, tạo mới, hoặc để chưa xếp bài
  const lessonRows = (tk: string) => [...(groups.get(tk)?.lessons ?? [])].map(([lk, l]) => {
    const have = inTopic(topicOf(tk))
    if (!lk && (!tk || !have.length)) return null
    return <div className="topic-map lesson-map" key={lk}><span>{l.name || 'Câu không ghi bài'} <small>({l.n} câu)</small></span>
      <select aria-label={`Đưa “${l.name || 'câu không ghi bài'}” vào bài`} value={lessonOf(tk, lk)} onChange={(e) => setLessonMap({ ...lessonMap, [`${tk}|${topicOf(tk)}|${lk}`]: e.target.value })}>
        {lk && <option value="new">Tạo bài mới</option>}<option value="">Chưa xếp bài</option>{have.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
  })
  const loose = good.filter(({ q }) => !place(q).l).length
  const unit = src === 'excel' ? 'Dòng' : 'Câu'
  const shown = onlyBad ? rows.filter((r) => r.error) : rows
  return (
    <Modal wide title="Nhập câu hỏi từ tệp" onClose={onClose} footer={<>
      <span className="muted">{rows.length > 0 && <>{good.length} câu sẵn sàng{saved.size > 0 && `, ${saved.size} câu đã nhập`}{bad.length > 0 && `, ${bad.length} câu cần sửa`}{loose > 0 && `. ${loose} câu chưa xếp bài`}</>}</span>
      <button className="btn primary" disabled={busy || reading || waiting || !good.length || later !== text} onClick={save}>{busy ? 'Đang nhập…' : waiting ? 'Đang xử lý hình…' : `Nhập ${good.length || ''} câu`}</button></>}>
      <div className="editor">
        <div className="stack">
          <div className="seg" role="radiogroup" aria-label="Nguồn câu hỏi">{SRC.map(([k, l]) => (
            <label key={k} className={src === k ? 'on' : ''}><input type="radio" name="src" checked={src === k} disabled={busy} onChange={() => { reset(); setSrc(k) }} />{l}</label>))}</div>

          {src !== 'text' && <div className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) open(f) }}>
            {src === 'word' ? <FileText size={28} /> : <FileSpreadsheet size={28} />}
            <p>{reading ? 'Đang đọc tệp…' : file ? <><b>{file}</b>: nhận ra {rows.length} câu</> : `Kéo tệp ${src === 'word' ? '.docx' : '.xlsx'} vào đây, hoặc`}</p>
            <div className="actions">
              <label className="btn primary"><FileUp size={17} />{file ? 'Chọn tệp khác' : 'Chọn tệp'}<input type="file" hidden accept={src === 'word' ? '.docx,.doc' : '.xlsx'} disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) open(f) }} /></label>
              <button className="btn" onClick={() => (src === 'word' ? saveBlob(writeDocx(SAMPLE.split('\n')), 'Mau cau hoi.docx') : saveExcel('Mau cau hoi.xlsx', EXCEL_HEAD, EXCEL_SAMPLE).catch(toastError))}><Download size={17} />Tải tệp mẫu</button>
            </div>
          </div>}

          <MetaFields cat={cat} v={meta} set={(p) => setMeta({ ...meta, ...p } as Meta)} topicLabel="Chủ đề mặc định" lessonLabel="Bài mặc định" topicHint="Dùng cho câu không ghi chủ đề trong tệp" levelLabel="Mức độ mặc định" />

          {names.length > 0 && <fieldset><legend>Chủ đề và bài ghi trong tệp</legend>
            {names.map(([k, name]) => <div className="topic-group" key={k}><div className="topic-map">
              <span>{name} <small>({groups.get(k)?.n} câu)</small></span>
              <select aria-label={`Đưa “${name}” vào chủ đề`} value={target(k)} onChange={(e) => setMap({ ...map, [k]: e.target.value })}>
                <option value="new">Tạo chủ đề mới</option>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select></div>{lessonRows(k)}</div>)}
          </fieldset>}
          {[...(groups.get('')?.lessons.keys() ?? [])].some(Boolean) && <fieldset><legend>Bài ghi trong tệp, thuộc chủ đề mặc định</legend><div className="topic-group">{lessonRows('')}</div></fieldset>}

          {src === 'excel' ? <details><summary>Cách điền tệp Excel</summary><ul className="plain">
            <li>Mỗi dòng một câu. Cần có cột <b>Nội dung câu hỏi</b> và <b>Đáp án</b>.</li>
            <li>Dạng câu: Nhiều phương án, Đúng/Sai hoặc Trả lời ngắn. Để trống thì hệ thống tự đoán.</li>
            <li>Đáp án: chữ cái (B); Đ S Đ S; hoặc kết quả (2,5). Nhiều cách viết đúng thì ngăn bằng dấu |</li>
            <li>Cột <b>Chủ đề</b> và <b>Bài học</b> cho biết câu thuộc bài nào của chủ đề nào. Để trống thì theo chủ đề, bài mặc định.</li>
            <li>Mức độ: Biết, Hiểu, Vận dụng. Công thức đặt giữa hai dấu $.</li>
            <li>Hình ảnh trong Excel không được đọc, hãy thêm sau hoặc dùng tệp Word.</li></ul></details>
            : <details open={src === 'text'}><summary>Cách trình bày đề</summary><ul className="plain">
              <li>Mỗi câu bắt đầu bằng <b>Câu 1.</b> Dạng câu tự nhận ra: A. B. C. D. là nhiều phương án; a) b) c) d) là đúng/sai; không có phương án là trả lời ngắn.</li>
              <li>Đáp án: ghi dòng <b>Đáp án: B</b>{src === 'word' && ', hoặc gạch chân, tô đỏ, tô nền chữ cái của phương án đúng'}.</li>
              <li>Ghi <b>Chủ đề: Hàm số</b> trước một nhóm câu để xếp cả nhóm vào chủ đề đó. Bên dưới ghi <b>Bài học: Tính đơn điệu</b> (hoặc <b>Bài 1. Tính đơn điệu</b> ngay trước câu đầu của bài) để xếp các câu sau đó vào bài.</li>
              <li>Mức độ (không bắt buộc): <b>Câu 1. [Hiểu]</b> hoặc [NB], [TH], [VD].</li>
              {src === 'word' && <li>Hình ảnh và công thức được đọc tự động, gồm Equation của Word, MathType và Equation 3.0 đời cũ.</li>}</ul></details>}

          {src !== 'excel' && (src === 'text' || file) && <Field label={src === 'text' ? 'Dán nội dung đề' : 'Nội dung đọc được (sửa trực tiếp nếu cần)'}>
            <textarea className="raw" rows={16} value={text} disabled={busy} spellCheck={false} onChange={(e) => setText(e.target.value)} placeholder={SAMPLE} /></Field>}
        </div>

        <div className="preview"><div className="between"><h3>Kết quả nhận dạng</h3>{bad.length > 0 && <label className="check"><input type="checkbox" checked={onlyBad} onChange={(e) => setOnlyBad(e.target.checked)} />Chỉ hiện câu cần sửa</label>}</div>
          {!rows.length && <p className="muted">Các câu nhận ra được sẽ hiện ở đây để kiểm tra trước khi nhập.</p>}
          {shown.map(({ q, error }, i) => {
            const { t: to, l, lesson } = place(q)
            return <div key={i} className={saved.has(sig(q)) ? 'is-saved' : ''}>
              <div className="meta"><b>{unit} {q.no}</b><span>{LEVELS[q.level ?? meta.level]}</span><span>{to === 'new' ? `${q.topic} (chủ đề mới)` : topics.find((t) => String(t.id) === to)?.name}{to && ` · ${lesson ? lesson + (l === 'new' ? ' (bài mới)' : '') : 'chưa xếp bài'}`}</span>{saved.has(sig(q)) && <span className="mark right">Đã nhập</span>}</div>
              {error && <p className="error">{error}</p>}
              <QuestionCard q={{ ...asKey(q), answer: q.answer ?? (q.type === 'mcq' ? null : []), image: urls[imgKey(q)] ?? null, id: -i - 1 }} no={i + 1} review value={null} /></div>
          })}
        </div>
      </div>
    </Modal>
  )
}
