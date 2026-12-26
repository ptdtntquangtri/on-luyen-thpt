import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FileUp, Grid3x3, Plus } from 'lucide-react'
import { rpc } from '../lib/api'
import { fmtTime, STATUS } from '../lib/util'
import { Empty, Failed, Loading, PageHead, useLoad } from '../components/ui'
import { useAuth } from '../App'

export default function Exams() {
  const { user } = useAuth(), [s, setS] = useState(''), [st, setSt] = useState('')
  const { data, error, reload } = useLoad<any[]>(() => rpc('list_exams'), [])
  if (error) return <Failed error={error} retry={reload} />
  if (!data) return <Loading />
  const rows = data.filter((e) => (!st || e.status === st) && (e.title + e.code + e.subject).toLowerCase().includes(s.toLowerCase()))
  return (
    <>
      <PageHead title="Đề thi" sub={`${data.length} đề`}><Link className="btn" to="/de-thi/pdf"><FileUp size={18} />Ra đề từ PDF</Link><Link className="btn" to="/ma-tran"><Grid3x3 size={18} />Bốc từ ma trận</Link><Link className="btn primary" to="/de-thi/moi"><Plus size={18} />Tạo đề thi</Link></PageHead>
      <div className="filters">
        <input type="search" placeholder="Tìm tên đề, mã, môn" aria-label="Tìm đề thi" value={s} onChange={(e) => setS(e.target.value)} />
        <select aria-label="Trạng thái" value={st} onChange={(e) => setSt(e.target.value)}><option value="">Mọi trạng thái</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      {!rows.length ? <Empty title={data.length ? 'Không có đề phù hợp' : 'Chưa có đề thi'}>{!data.length && 'Tạo đề, chọn câu hỏi từ ngân hàng rồi mở đề để lấy mã và QR.'}</Empty> : (
        <div className="table panel"><table>
          <thead><tr><th>Đề thi</th><th>Mã</th><th>Trạng thái</th><th>Lớp</th><th className="num">Số câu</th><th className="num">Phút</th><th className="num">Lượt làm</th></tr></thead>
          <tbody>{rows.map((e) => (
            <tr key={e.id}><td><Link to={`/de-thi/${e.id}`}><strong>{e.title}</strong></Link><small>{e.subject} {e.grade}{e.kind === 'practice' && ' · luyện tập'}{user!.role === 'admin' && ` · ${e.owner}`}{e.closes_at && ` · hạn ${fmtTime(e.closes_at)}`}</small></td>
              <td><code>{e.code}</code></td><td><span className={'tag ' + e.status}>{STATUS[e.status]}</span>{e.room && <Link className="room-link" to={`/truc-tiep/${e.room}`}>Đang thi trực tiếp</Link>}</td><td>{e.classes.join(', ') || 'Mọi lớp'}</td>
              <td className="num">{e.questions}</td><td className="num">{e.duration_min}</td><td className="num">{e.attempts}</td></tr>))}</tbody>
        </table></div>)}
    </>
  )
}
