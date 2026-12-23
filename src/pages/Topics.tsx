import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { rpc, type Catalog, type Topic } from '../lib/api'
import { ask, Empty, Failed, Field, Loading, Modal, PageHead, toast, toastError, useBusy, useLoad } from '../components/ui'
import { saveMeta, startMeta } from './Questions'

export default function Topics() {
  const { data: cat, error, reload } = useLoad<Catalog>(() => rpc('catalog'), [])
  if (error) return <Failed error={error} retry={reload} />
  return cat ? <Page cat={cat} reload={reload} /> : <Loading />
}

function Page({ cat, reload }: { cat: Catalog; reload: () => void }) {
  const [m, setM] = useState(() => startMeta(cat)), [names, setNames] = useState<string | null>(null)
  const [ren, setRen] = useState<Topic | null>(null), [move, setMove] = useState<{ t: Topic; to: string } | null>(null), [busy, run] = useBusy()
  const pick = (p: Partial<typeof m>) => { const x = { ...m, ...p, topic_id: null }; setM(x); saveMeta(x) }
  const list = cat.topics.filter((t) => t.subject_id === m.subject_id && t.grade === m.grade), subject = cat.subjects.find((s) => s.id === m.subject_id)?.name
  const count = (id: number) => cat.topics.filter((t) => t.subject_id === id && t.grade === m.grade).length

  const add = () => run(async () => {
    const rows = names!.split('\n').map((s) => s.trim()).filter(Boolean)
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
  return (
    <>
      <PageHead title="Chủ đề" sub="Sắp xếp câu hỏi theo chủ đề của từng môn, từng khối"><button className="btn primary" onClick={() => setNames('')}><Plus size={18} />Thêm chủ đề</button></PageHead>
      <div className="topics">
        <nav className="panel subj" aria-label="Môn học">{cat.subjects.map((s) => <button key={s.id} aria-current={s.id === m.subject_id} onClick={() => pick({ subject_id: s.id })}>{s.name}<small>{count(s.id) || ''}</small></button>)}</nav>
        <section className="panel">
          <div className="between"><h2>{subject} {m.grade}</h2>
            <div className="seg" role="radiogroup" aria-label="Khối">{[10, 11, 12].map((g) => <label key={g} className={m.grade === g ? 'on' : ''}><input type="radio" name="grade" checked={m.grade === g} onChange={() => pick({ grade: g })} />Khối {g}</label>)}</div></div>
          {!list.length ? <Empty title="Chưa có chủ đề">Bấm “Thêm chủ đề” và dán cả danh sách, mỗi dòng một chủ đề.</Empty> :
            <ul className="rows">{list.map((t) => <li key={t.id}><span><b>{t.name}</b> <small><Link to={`/cau-hoi?mon=${t.subject_id}&khoi=${t.grade}&chude=${t.id}`}>{t.questions} câu hỏi</Link></small></span>
              {t.mine && <span className="row-actions"><button className="icon" aria-label={`Đổi tên ${t.name}`} title="Đổi tên" onClick={() => setRen(t)}><Pencil size={16} /></button>
                <button className="icon" aria-label={`Xóa ${t.name}`} title="Xóa" onClick={() => del(t)}><Trash2 size={16} /></button></span>}</li>)}</ul>}
        </section>
      </div>
      {names != null && <Modal small title={`Thêm chủ đề ${subject} ${m.grade}`} onClose={() => setNames(null)} footer={<button className="btn primary" disabled={busy || !names.trim()} onClick={add}>Thêm</button>}>
        <Field label="Tên chủ đề" hint="Mỗi dòng một chủ đề"><textarea autoFocus rows={7} value={names} onChange={(e) => setNames(e.target.value)} /></Field></Modal>}
      {ren && <Modal small title="Đổi tên chủ đề" onClose={() => setRen(null)} footer={<button className="btn primary" form="ren" disabled={busy}>Lưu</button>}>
        <form id="ren" onSubmit={(e) => { e.preventDefault(); run(async () => { await rpc('rename_topic', { p_id: ren.id, p_name: ren.name }); toast('Đã đổi tên'); setRen(null); reload() }) }}>
          <Field label="Tên chủ đề"><input autoFocus required maxLength={150} value={ren.name} onChange={(e) => setRen({ ...ren, name: e.target.value })} /></Field></form></Modal>}
      {move && <Modal small title="Xóa hoặc gộp chủ đề" onClose={() => setMove(null)} footer={<button className="btn danger" disabled={busy || !move.to} onClick={() => run(async () => {
        await rpc('delete_topic', { p_id: move.t.id, p_move_to: move.to }); toast('Đã chuyển câu hỏi và xóa chủ đề'); setMove(null); reload() })}>Chuyển câu hỏi và xóa</button>}>
        <div className="stack"><p>“{move.t.name}” đang có câu hỏi. Chọn chủ đề nhận các câu này, sau đó chủ đề cũ sẽ được xóa.</p>
          <Field label="Chuyển sang"><select value={move.to} onChange={(e) => setMove({ ...move, to: e.target.value })}><option value="">Chọn chủ đề</option>{list.filter((t) => t.id !== move.t.id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field></div></Modal>}
    </>
  )
}
