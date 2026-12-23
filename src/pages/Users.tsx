import { useEffect, useState } from 'react'
import { Download, FileUp, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react'
import { rpc, type Catalog, type Role } from '../lib/api'
import { makePassword, makeUsername, usernameSuffix, readExcel, ROLES, saveExcel } from '../lib/util'
import { ask, Empty, Failed, Field, Loading, Modal, PageHead, Pager, toast, toastError, useBusy, useLoad } from '../components/ui'
import { useAuth } from '../App'

interface Row { id: string; username: string; full_name: string; role: Role; class_id: number | null; class: string | null; is_active: boolean }

export default function Users() {
  const { user } = useAuth(), adm = user!.role === 'admin'
  const [role, setRole] = useState<Role | ''>('student'), [cls, setCls] = useState(''), [typed, setTyped] = useState(''), [search, setSearch] = useState(''), [page, setPage] = useState(0)
  const cat = useLoad<Catalog>(() => rpc('catalog'), [])
  const l = useLoad<{ total: number; rows: Row[] }>(() => rpc('list_users', { p_role: role || null, p_class: cls || null, p_search: search, p_page: page }), [role, cls, search, page])
  useEffect(() => { const t = setTimeout(() => setSearch(typed), 300); return () => clearTimeout(t) }, [typed])
  useEffect(() => setPage(0), [role, cls, search])
  const [edit, setEdit] = useState<Partial<Row> | null>(null), [imp, setImp] = useState(false), [reset, setReset] = useState<Row | null>(null)
  const refresh = () => { l.reload(); cat.reload() }
  const del = async (r: Row) => {
    if (!await ask('Xóa tài khoản?', `${r.full_name} (${r.username})${r.role === 'student' ? '\nToàn bộ bài làm và điểm của học sinh này cũng bị xóa. Nếu chỉ muốn ngừng sử dụng, hãy khóa tài khoản.' : ''}`, 'Xóa', true)) return
    try { await rpc('delete_user', { p_id: r.id }); toast('Đã xóa tài khoản'); refresh() } catch (e) { toastError(e) }
  }
  if (cat.error) return <Failed error={cat.error} retry={cat.reload} />
  if (!cat.data) return <Loading />
  return (
    <>
      <PageHead title={adm ? 'Tài khoản' : 'Học sinh'} sub={l.data ? `${l.data.total} tài khoản` : ' '}>
        {adm && <><button className="btn" onClick={() => setImp(true)}><FileUp size={18} />Nhập từ Excel</button><button className="btn primary" onClick={() => setEdit({ role: role || 'student' })}><Plus size={18} />Thêm tài khoản</button></>}
      </PageHead>
      <div className="filters">
        <input type="search" placeholder="Tìm họ tên, tên đăng nhập" aria-label="Tìm tài khoản" value={typed} onChange={(e) => setTyped(e.target.value)} />
        {adm && <select aria-label="Vai trò" value={role} onChange={(e) => { setRole(e.target.value as Role); setCls('') }}><option value="">Mọi vai trò</option>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
        {role === 'student' && <select aria-label="Lớp" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Mọi lớp</option>{cat.data.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      </div>
      {l.error ? <Failed error={l.error} retry={l.reload} /> : !l.data ? <Loading /> : !l.data.rows.length ? <Empty title="Không có tài khoản phù hợp">{adm && 'Thêm từng người, hoặc nhập cả lớp từ Excel.'}</Empty> : (
        <div className="table panel"><table>
          <thead><tr><th>Họ và tên</th><th>Tên đăng nhập</th><th>Vai trò</th><th>Lớp</th><th>Trạng thái</th><th /></tr></thead>
          <tbody>{l.data.rows.map((r) => <tr key={r.id}><td><strong>{r.full_name}</strong></td><td>{r.username}</td><td>{ROLES[r.role]}</td><td>{r.class ?? '–'}</td>
            <td><span className={'tag ' + (r.is_active ? 'open' : 'closed')}>{r.is_active ? 'Hoạt động' : 'Đã khóa'}</span></td>
            <td className="row-actions"><button className="icon" title="Đặt lại mật khẩu" aria-label={`Đặt lại mật khẩu ${r.username}`} onClick={() => setReset(r)}><KeyRound size={17} /></button>
              {adm && <><button className="icon" title="Sửa" aria-label={`Sửa ${r.username}`} onClick={() => setEdit(r)}><Pencil size={17} /></button><button className="icon" title="Xóa" aria-label={`Xóa ${r.username}`} onClick={() => del(r)}><Trash2 size={17} /></button></>}</td></tr>)}</tbody>
        </table></div>)}
      {l.data && <Pager page={page} size={50} total={l.data.total} set={setPage} />}
      {edit && <EditUser cat={cat.data} init={edit} onClose={() => setEdit(null)} onSaved={refresh} />}
      {reset && <Reset row={reset} onClose={() => setReset(null)} />}
      {imp && <ImportUsers onClose={() => setImp(false)} onSaved={refresh} />}
    </>
  )
}

function EditUser({ cat, init, onClose, onSaved }: { cat: Catalog; init: Partial<Row>; onClose: () => void; onSaved: () => void }) {
  const [u, setU] = useState({ username: '', full_name: '', role: 'student' as Role, class_id: null as number | null, is_active: true, password: init.id ? '' : makePassword(), ...init }), [busy, run] = useBusy()
  const [suffix, setSuffix] = useState(() => (init.id ? '' : usernameSuffix())) // còn khác rỗng: đang gợi ý tên đăng nhập theo họ tên
  const save = () => run(async () => { await rpc('save_user', { p_data: u }); toast('Đã lưu tài khoản'); onSaved(); onClose() })
  return (
    <Modal small title={u.id ? 'Sửa tài khoản' : 'Thêm tài khoản'} onClose={onClose} footer={<button className="btn primary" form="user" disabled={busy}>Lưu tài khoản</button>}>
      <form id="user" className="stack" onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field label="Họ và tên"><input required value={u.full_name} onChange={(e) => setU({ ...u, full_name: e.target.value, ...(suffix ? { username: e.target.value.trim() ? makeUsername(e.target.value, suffix) : '' } : {}) })} /></Field>
        <Field label="Tên đăng nhập" hint="Chữ không dấu, số, dấu chấm hoặc gạch ngang"><input required autoCapitalize="none" value={u.username} onChange={(e) => { setSuffix(''); setU({ ...u, username: e.target.value.toLowerCase() }) }} /></Field>
        {!u.id && <Field label="Mật khẩu ban đầu" hint="Ghi lại để gửi cho người dùng"><input required minLength={6} value={u.password} onChange={(e) => setU({ ...u, password: e.target.value })} /></Field>}
        <Field label="Vai trò"><select value={u.role} onChange={(e) => setU({ ...u, role: e.target.value as Role })}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {u.role === 'student' && <Field label="Lớp"><select value={u.class_id ?? ''} onChange={(e) => setU({ ...u, class_id: +e.target.value || null })}><option value="">Chưa xếp lớp</option>{cat.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        <label className="check"><input type="checkbox" checked={u.is_active} onChange={(e) => setU({ ...u, is_active: e.target.checked })} />Cho phép đăng nhập</label>
      </form>
    </Modal>
  )
}

function Reset({ row, onClose }: { row: Row; onClose: () => void }) {
  const [p, setP] = useState(makePassword), [done, setDone] = useState(false), [busy, run] = useBusy()
  return (
    <Modal small title="Đặt lại mật khẩu" onClose={onClose} footer={done ? <button className="btn primary" onClick={onClose}>Xong</button> :
      <button className="btn primary" disabled={busy} onClick={() => run(async () => { await rpc('reset_password', { p_id: row.id, p_password: p }); setDone(true) })}>Đặt mật khẩu này</button>}>
      <div className="stack"><p>{row.full_name} ({row.username})</p>
        {done ? <p>Mật khẩu mới: <code className="pw">{p}</code></p> : <Field label="Mật khẩu mới"><input minLength={6} value={p} onChange={(e) => setP(e.target.value)} /></Field>}</div>
    </Modal>
  )
}

type Imp = { full_name: string; class: string; username: string; password: string }
function ImportUsers({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [role, setRole] = useState<'student' | 'teacher'>('student'), [rows, setRows] = useState<Imp[]>([]), [n, setN] = useState(0), [busy, run] = useBusy()
  const [res, setRes] = useState<{ ok: Imp[]; errors: any[] } | null>(null)
  const read = async (f: File) => {
    try {
      const data = await readExcel(f), norm = (s: string) => s.toLowerCase().normalize('NFC')
      const h = data.findIndex((r) => r.some((c) => /họ\s*(và|,)?\s*tên/.test(norm(c))))
      if (h < 0) throw new Error('Không thấy cột “Họ và tên”. Hãy dùng tệp mẫu.')
      const col = (re: RegExp) => data[h].findIndex((c) => re.test(norm(c)))
      const [cn, cc, cu, cp] = [col(/họ\s*(và|,)?\s*tên/), col(/lớp/), col(/đăng nhập|username/), col(/mật khẩu|password/)]
      const out = data.slice(h + 1).filter((r) => r[cn]).map((r) => ({ full_name: r[cn], class: r[cc] ?? '', username: (r[cu] || makeUsername(r[cn])).toLowerCase(), password: r[cp] || makePassword() }))
      if (!out.length) throw new Error('Tệp không có dòng dữ liệu nào.')
      setRows(out)
    } catch (e) { toastError(e) }
  }
  const send = () => run(async () => {
    const errors: any[] = []
    let sent = 0
    try {
      // Chia nhỏ vì mã hóa mật khẩu tốn thời gian, tránh vượt giới hạn mỗi lần gọi
      for (; sent < rows.length; sent += 25) { errors.push(...(await rpc('import_users', { p_role: role, p_rows: rows.slice(sent, sent + 25) })).errors); setN(Math.min(rows.length, sent + 25)) }
    } finally {
      // Kể cả khi đứt mạng giữa chừng, vẫn trả lại mật khẩu của các dòng đã tạo
      const bad = new Set(errors.map((e) => e.username))
      if (sent) { setRes({ ok: rows.slice(0, sent).filter((r) => !bad.has(r.username)), errors: [...errors, ...rows.slice(sent).map((r) => ({ ...r, error: 'Chưa gửi được, hãy nhập lại dòng này' }))] }); onSaved() }
    }
  })
  const file = () => saveExcel('Tai khoan.xlsx', ['Họ và tên', 'Lớp', 'Tên đăng nhập', 'Mật khẩu'], res!.ok.map((r) => [r.full_name, r.class, r.username, r.password])).catch(toastError)
  return (
    <Modal title="Nhập tài khoản từ Excel" onClose={onClose} footer={res ? <><button className="btn primary" onClick={file} disabled={!res.ok.length}><Download size={17} />Tải danh sách tài khoản</button><button className="btn" onClick={onClose}>Đóng</button></>
      : <button className="btn primary" disabled={!rows.length || busy} onClick={send}>{busy ? `Đang tạo ${n}/${rows.length}` : `Tạo ${rows.length || ''} tài khoản`}</button>}>
      {res ? <div className="stack"><p><b>Đã tạo {res.ok.length} tài khoản.</b> Tải danh sách về ngay để phát cho học sinh, vì mật khẩu được mã hóa và không xem lại được.</p>
        {res.errors.length > 0 && <><p className="error">{res.errors.length} dòng chưa tạo được:</p><ul className="plain">{res.errors.map((e, i) => <li key={i}>{e.full_name} ({e.username}): {e.error}</li>)}</ul></>}</div> : (
        <div className="stack">
          <Field label="Loại tài khoản"><select value={role} onChange={(e) => setRole(e.target.value as 'student')}><option value="student">Học sinh</option><option value="teacher">Giáo viên</option></select></Field>
          <p>Tệp cần cột <b>Họ và tên</b>; học sinh thêm cột <b>Lớp</b>. Cột Tên đăng nhập và Mật khẩu có thể để trống, hệ thống tự tạo. Lớp chưa có sẽ được thêm.</p>
          <div className="actions"><button className="btn" onClick={() => saveExcel('Mau nhap tai khoan.xlsx', ['Họ và tên', 'Lớp', 'Tên đăng nhập', 'Mật khẩu'], [['Nguyễn Văn An', '12A1', '', ''], ['Trần Thị Bình', '12A1', 'binh.12a1', 'binh2026']]).catch(toastError)}><Download size={17} />Tải tệp mẫu</button>
            <label className="btn primary"><FileUp size={17} />Chọn tệp Excel<input type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) read(f) }} /></label></div>
          {rows.length > 0 && <div className="table"><table><thead><tr><th>Họ và tên</th><th>Lớp</th><th>Tên đăng nhập</th><th>Mật khẩu</th></tr></thead>
            <tbody>{rows.slice(0, 8).map((r, i) => <tr key={i}><td>{r.full_name}</td><td>{r.class}</td><td>{r.username}</td><td>{r.password}</td></tr>)}</tbody></table>{rows.length > 8 && <p className="muted">và {rows.length - 8} dòng nữa</p>}</div>}
        </div>)}
    </Modal>
  )
}
