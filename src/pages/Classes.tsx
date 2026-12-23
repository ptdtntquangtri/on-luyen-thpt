import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { rpc, type Catalog } from '../lib/api'
import { ask, Empty, Failed, Field, Loading, Modal, PageHead, toast, toastError, useBusy, useLoad } from '../components/ui'

type Item = { id: number | null; name: string; grade?: number }
export default function Classes() {
  const { data, error, reload } = useLoad<Catalog>(() => rpc('catalog'), [])
  const [edit, setEdit] = useState<{ kind: 'class' | 'subject'; item: Item } | null>(null), [busy, run] = useBusy()
  if (error) return <Failed error={error} retry={reload} />
  if (!data) return <Loading />
  const del = async (kind: 'class' | 'subject', x: Item) => {
    if (!await ask(`Xóa ${kind === 'class' ? 'lớp' : 'môn'} ${x.name}?`, 'Chỉ xóa được khi không còn dữ liệu liên quan.', 'Xóa', true)) return
    try { await rpc('delete_' + kind, { p_id: x.id }); toast('Đã xóa'); reload() } catch (e) { toastError(e) }
  }
  const save = () => run(async () => {
    const { kind, item } = edit!
    await rpc('save_' + kind, { p_id: item.id, p_name: item.name, ...(kind === 'class' ? { p_grade: item.grade } : {}) })
    toast('Đã lưu'); setEdit(null); reload()
  })
  const tools = (kind: 'class' | 'subject', x: Item) => <span className="row-actions">
    <button className="icon" aria-label={`Sửa ${x.name}`} onClick={() => setEdit({ kind, item: x })}><Pencil size={16} /></button>
    <button className="icon" aria-label={`Xóa ${x.name}`} onClick={() => del(kind, x)}><Trash2 size={16} /></button></span>
  return (
    <>
      <PageHead title="Lớp và môn học" />
      <div className="two">
        <section className="panel"><div className="between"><h2>Lớp</h2><button className="btn" onClick={() => setEdit({ kind: 'class', item: { id: null, name: '', grade: 12 } })}>Thêm lớp</button></div>
          {!data.classes.length ? <Empty title="Chưa có lớp">Lớp cũng được tạo tự động khi nhập học sinh từ Excel.</Empty> :
            <ul className="rows">{data.classes.map((c) => <li key={c.id}><span><b>{c.name}</b> <small>khối {c.grade}, {c.students} học sinh</small></span>{tools('class', c)}</li>)}</ul>}</section>
        <section className="panel"><div className="between"><h2>Môn học</h2><button className="btn" onClick={() => setEdit({ kind: 'subject', item: { id: null, name: '' } })}>Thêm môn</button></div>
          <ul className="rows">{data.subjects.map((s) => <li key={s.id}><b>{s.name}</b>{tools('subject', s)}</li>)}</ul></section>
      </div>
      {edit && <Modal small title={edit.kind === 'class' ? 'Lớp' : 'Môn học'} onClose={() => setEdit(null)} footer={<button className="btn primary" form="cat" disabled={busy}>Lưu</button>}>
        <form id="cat" className="stack" onSubmit={(e) => { e.preventDefault(); save() }}>
          <Field label={edit.kind === 'class' ? 'Tên lớp' : 'Tên môn'}><input autoFocus required value={edit.item.name} onChange={(e) => setEdit({ ...edit, item: { ...edit.item, name: e.target.value } })} /></Field>
          {edit.kind === 'class' && <Field label="Khối"><select value={edit.item.grade} onChange={(e) => setEdit({ ...edit, item: { ...edit.item, grade: +e.target.value } })}>{[10, 11, 12].map((g) => <option key={g}>{g}</option>)}</select></Field>}
        </form></Modal>}
    </>
  )
}
