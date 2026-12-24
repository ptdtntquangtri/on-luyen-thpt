import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, Download, FileSpreadsheet, FileUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { rpc, type Catalog, type Lesson, type Topic } from '../lib/api'
import { ask, Empty, Failed, Field, Loading, Modal, PageHead, toast, toastError, useBusy, useLoad } from '../components/ui'
import { saveMeta, startMeta } from './Questions'
import { parseTopics, TOPIC_HEAD, type TopicRow } from '../lib/parse'
import { readSheetRaw, saveExcel } from '../lib/util'

export default function Topics() {
  const { data: cat, error, reload } = useLoad<Catalog>(() => rpc('catalog'), [])
  if (error) return <Failed error={error} retry={reload} />
  return cat ? <Page cat={cat} reload={reload} /> : <Loading />
}

function Page({ cat, reload }: { cat: Catalog; reload: () => void }) {
  const [m, setM] = useState(() => startMeta(cat)), [names, setNames] = useState<string | null>(null), [imp, setImp] = useState(false), [into, setInto] = useState<Topic | null>(null), [open, setOpen] = useState<Set<number>>(new Set())
  const [ren, setRen] = useState<{ id: number; name: string; lesson: boolean } | null>(null), [move, setMove] = useState<{ t: Topic; to: string } | null>(null), [busy, run] = useBusy()
  const pick = (p: Partial<typeof m>) => { const x = { ...m, ...p, topic_id: null }; setM(x); saveMeta(x) }
  const list = cat.topics.filter((t) => t.subject_id === m.subject_id && t.grade === m.grade), subject = cat.subjects.find((s) => s.id === m.subject_id)?.name
  const count = (id: number) => cat.topics.filter((t) => t.subject_id === id && t.grade === m.grade).length

  const add = () => run(async () => {
    const rows = names!.split('\n').map((s) => s.trim()).filter(Boolean)
    if (into) {
      const r = await rpc('add_lessons', { p_subject: into.subject_id, p_grade: into.grade, p_rows: rows.map((lesson) => ({ topic: into.name, lesson })) })
      toast(r.lessons < rows.length ? `Đã thêm ${r.lessons} bài học, ${rows.length - r.lessons} bài đã có sẵn` : `Đã thêm ${r.lessons} bài học`); setOpen(new Set([...open, into.id])); setNames(null); return reload()
    }
    const r = await rpc('add_topics', { p_subject: m.subject_id, p_grade: m.grade, p_names: rows })
    toast(r.added < rows.length ? `Đã thêm ${r.added} chủ đề, ${rows.length - r.added} chủ đề đã có sẵn` : `Đã thêm ${r.added} chủ đề`); setNames(null); reload()
  })
  const del = async (t: Topic) => {
    if (t.questions) return setMove({ t, to: '' })
    if (!await ask('Xóa chủ đề?', t.name, 'Xóa', true)) return
    try { await rpc('delete_topic', { p_id: t.id }); toast('Đã xóa chủ đề'); reload() } catch (e) {
      // Chỉ còn câu đã ẩn (nằm trong đề cũ) cũng cần chuyển sang chủ đề khác
      if (/còn câu hỏi/.test((e as Error).message)) setMove({ t, to: '' }); else toastError(e)
    }
  }
  const flip = (id: number) => { const n = new Set(open); n.has(id) ? n.delete(id) : n.add(id); setOpen(n) }
  const delLesson = async (l: Lesson) => {
    if (!await ask('Xóa bài học?', l.name + (l.questions ? `\n${l.questions} câu hỏi của bài vẫn còn trong chủ đề, chỉ trở về “chưa xếp bài”.` : ''), 'Xóa', true)) return
    try { await rpc('delete_lesson', { p_id: l.id }); toast('Đã xóa bài học'); reload() } catch (e) { toastError(e) }
  }
  return (
    <>
      <PageHead title="Chủ đề và bài học" sub="Sắp xếp câu hỏi theo chủ đề, bài học của từng môn, từng khối"><button className="btn" onClick={() => setImp(true)}><FileUp size={18} />Nhập từ Excel</button><button className="btn primary" onClick={() => { setInto(null); setNames('') }}><Plus size={18} />Thêm chủ đề</button></PageHead>
      <div className="topics">
        <nav className="panel subj" aria-label="Môn học">{cat.subjects.map((s) => <button key={s.id} aria-current={s.id === m.subject_id} onClick={() => pick({ subject_id: s.id })}>{s.name}<small>{count(s.id) || ''}</small></button>)}</nav>
        <section className="panel">
          <div className="between"><h2>{subject} {m.grade}</h2>
            <div className="seg" role="radiogroup" aria-label="Khối">{[10, 11, 12].map((g) => <label key={g} className={m.grade === g ? 'on' : ''}><input type="radio" name="grade" checked={m.grade === g} onChange={() => pick({ grade: g })} />Khối {g}</label>)}</div></div>
          {!list.length ? <Empty title="Chưa có chủ đề">Bấm “Thêm chủ đề” để dán danh sách, hoặc “Nhập từ Excel” để đưa lên cả tệp.</Empty> :
            <ul className="rows">{list.map((t) => { const ls = cat.lessons.filter((l) => l.topic_id === t.id), rest = t.questions - ls.reduce((s, l) => s + l.questions, 0), on = open.has(t.id), link = `/cau-hoi?mon=${t.subject_id}&khoi=${t.grade}&chude=${t.id}`; return <li key={t.id} className="topic"><div>
              <button className="icon" aria-expanded={on} aria-label={`Bài học của ${t.name}`} title="Xem bài học" onClick={() => flip(t.id)}>{on ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</button>
              <span><b>{t.name}</b> <small><Link to={link}>{t.questions} câu hỏi</Link>, {ls.length} bài học{ls.length > 0 && rest > 0 && <>, <Link className="warn" to={`${link}&bai=none`}>{rest} câu chưa xếp bài</Link></>}</small></span>
              {t.mine && <span className="row-actions"><button className="icon" aria-label={`Đổi tên ${t.name}`} title="Đổi tên" onClick={() => setRen({ ...t, lesson: false })}><Pencil size={16} /></button>
                <button className="icon" aria-label={`Xóa ${t.name}`} title="Xóa" onClick={() => del(t)}><Trash2 size={16} /></button></span>}</div>
              {on && <ul className="rows lessons">{ls.map((l) => <li key={l.id}><span>{l.name} <small><Link to={`${link}&bai=${l.id}`}>{l.questions} câu hỏi</Link></small></span>
                {l.mine && <span className="row-actions"><button className="icon" aria-label={`Đổi tên bài ${l.name}`} title="Đổi tên" onClick={() => setRen({ ...l, lesson: true })}><Pencil size={16} /></button>
                  <button className="icon" aria-label={`Xóa bài ${l.name}`} title="Xóa" onClick={() => delLesson(l)}><Trash2 size={16} /></button></span>}</li>)}
                <li><button className="btn link" onClick={() => { setInto(t); setNames('') }}><Plus size={16} />Thêm bài học</button></li></ul>}</li> })}</ul>}
        </section>
      </div>
      {names != null && <Modal small title={into ? `Thêm bài học vào “${into.name}”` : `Thêm chủ đề ${subject} ${m.grade}`} onClose={() => setNames(null)} footer={<button className="btn primary" disabled={busy || !names.trim()} onClick={add}>Thêm</button>}>
        <Field label={into ? 'Tên bài học' : 'Tên chủ đề'} hint={into ? 'Mỗi dòng một bài' : 'Mỗi dòng một chủ đề'}><textarea autoFocus rows={7} value={names} onChange={(e) => setNames(e.target.value)} /></Field></Modal>}
      {imp && <ImportTopics cat={cat} now={m} onClose={() => setImp(false)} onSaved={(g) => { pick(g); setImp(false); reload() }} />}
      {ren && <Modal small title={ren.lesson ? 'Đổi tên bài học' : 'Đổi tên chủ đề'} onClose={() => setRen(null)} footer={<button className="btn primary" form="ren" disabled={busy}>Lưu</button>}>
        <form id="ren" onSubmit={(e) => { e.preventDefault(); run(async () => { await rpc(ren.lesson ? 'rename_lesson' : 'rename_topic', { p_id: ren.id, p_name: ren.name }); toast('Đã đổi tên'); setRen(null); reload() }) }}>
          <Field label={ren.lesson ? 'Tên bài học' : 'Tên chủ đề'}><input autoFocus required maxLength={150} value={ren.name} onChange={(e) => setRen({ ...ren, name: e.target.value })} /></Field></form></Modal>}
      {move && <Modal small title="Xóa hoặc gộp chủ đề" onClose={() => setMove(null)} footer={<button className="btn danger" disabled={busy || !move.to} onClick={() => run(async () => {
        await rpc('delete_topic', { p_id: move.t.id, p_move_to: move.to }); toast('Đã chuyển câu hỏi và xóa chủ đề'); setMove(null); reload() })}>Chuyển câu hỏi và xóa</button>}>
        <div className="stack"><p>“{move.t.name}” đang có câu hỏi. Chọn chủ đề nhận các câu này, sau đó chủ đề cũ sẽ được xóa.</p>
          <Field label="Chuyển sang"><select value={move.to} onChange={(e) => setMove({ ...move, to: e.target.value })}><option value="">Chọn chủ đề</option>{list.filter((t) => t.id !== move.t.id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field></div></Modal>}
    </>
  )
}

type Group = { subject_id: number; grade: number }
function ImportTopics({ cat, now, onClose, onSaved }: { cat: Catalog; now: Group; onClose: () => void; onSaved: (g: Group) => void }) {
  const [rows, setRows] = useState<TopicRow[] | null>(null), [file, setFile] = useState(''), [reading, setReading] = useState(false), [busy, run] = useBusy()
  const subject = (id: number) => cat.subjects.find((s) => s.id === id)?.name ?? ''
  const good = rows?.filter((r) => !r.error && !r.exists) ?? [], bad = rows?.filter((r) => r.error) ?? [], old = rows?.filter((r) => r.exists) ?? []
  const by: Record<string, TopicRow[]> = {}
  for (const r of good) (by[`${r.subject_id}|${r.grade}`] ??= []).push(r)
  const groups = Object.values(by)

  const open = async (f: File) => {
    setReading(true)
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('Hãy chọn tệp Excel dạng .xlsx.')
      const r = parseTopics(await readSheetRaw(f), cat, now)
      if (!r.length) throw new Error('Tệp chưa có chủ đề nào.')
      setRows(r); setFile(f.name)
    } catch (e) { toastError(e) } finally { setReading(false) }
  }
  const sample = () => {
    const s = subject(now.subject_id)
    saveExcel('Mau chu de.xlsx', TOPIC_HEAD, [[s, now.grade, 'Tên chủ đề thứ nhất', 'Bài học 1'], ['', '', '', 'Bài học 2'], [s, now.grade, 'Tên chủ đề thứ hai', '']]).catch(toastError)
  }
  // Gửi lại lần nữa cũng không tạo trùng, nên nếu mất mạng giữa chừng chỉ cần bấm lại
  const save = () => run(async () => {
    let added = 0, lessons = 0
    for (const g of groups) for (let i = 0; i < g.length; i += 100) {
      const r = await rpc('add_lessons', { p_subject: g[0].subject_id, p_grade: g[0].grade, p_rows: g.slice(i, i + 100).map((r) => ({ topic: r.name, lesson: r.lesson })) })
      added += r.topics; lessons += r.lessons
    }
    toast(`Đã thêm ${added} chủ đề${lessons ? `, ${lessons} bài học` : ''}`)
    const here = groups.find((g) => g[0].subject_id === now.subject_id && g[0].grade === now.grade) ?? groups[0]
    onSaved({ subject_id: here[0].subject_id, grade: here[0].grade })
  })
  return (
    <Modal title="Nhập chủ đề từ Excel" onClose={onClose} footer={<>
      <span className="muted">{rows && <>{good.length} dòng mới{old.length > 0 && `, ${old.length} đã có`}{bad.length > 0 && `, ${bad.length} dòng cần sửa`}</>}</span>
      <button className="btn primary" disabled={busy || reading || !good.length} onClick={save}>{busy ? 'Đang nhập…' : `Nhập ${good.length || ''} dòng`}</button></>}>
      <div className="stack">
        <div className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !busy) open(f) }}>
          <FileSpreadsheet size={28} />
          <p>{reading ? 'Đang đọc tệp…' : file ? <><b>{file}</b>: {rows!.length} dòng</> : 'Kéo tệp .xlsx vào đây, hoặc'}</p>
          <div className="actions">
            <label className="btn primary"><FileUp size={17} />{file ? 'Chọn tệp khác' : 'Chọn tệp'}<input type="file" hidden accept=".xlsx" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) open(f) }} /></label>
            <button className="btn" onClick={sample}><Download size={17} />Tải tệp mẫu</button>
          </div>
        </div>
        {!rows ? <ul className="plain">
          <li>Tệp có các cột <b>Môn</b>, <b>Khối</b>, <b>Chủ đề</b>, <b>Bài học</b>. Mỗi dòng một bài; chỉ cần chủ đề thì để trống cột Bài học.</li>
          <li>Môn, khối, chủ đề để trống thì lấy theo dòng trên. Tệp không có hai cột này thì đưa hết vào <b>{subject(now.subject_id)} {now.grade}</b>.</li>
          <li>Chủ đề, bài học đã có sẽ được bỏ qua, không tạo trùng.</li></ul>
          : <div className="table topic-rows"><table><thead><tr><th>Dòng</th><th>Môn, khối</th><th>Chủ đề, bài học</th></tr></thead>
            <tbody>{[...bad, ...good, ...old].map((r) => <tr key={r.no}><td>{r.no}</td><td className="nowrap">{subject(r.subject_id) || '–'} {r.grade || ''}</td>
              <td>{r.name.length > 160 ? r.name.slice(0, 80) + '…' : r.name}{r.lesson && <> · {r.lesson.slice(0, 160)}</>}<small className={r.error ? 'wrong' : ''}>{r.error ?? (r.exists ? 'Đã có, bỏ qua' : 'Thêm mới')}</small></td></tr>)}</tbody></table></div>}
      </div>
    </Modal>
  )
}
