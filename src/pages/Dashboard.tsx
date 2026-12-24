import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { rpc } from '../lib/api'
import { fmtScore, STATUS } from '../lib/util'
import { Empty, Failed, Loading, PageHead, useLoad } from '../components/ui'
import { useAuth } from '../App'

export default function Dashboard() {
  const { user } = useAuth()
  const { data: d, error, reload } = useLoad(() => rpc('dashboard', {}, { retries: 2 }), [])
  if (error) return <Failed error={error} retry={reload} />
  if (!d) return <Loading />
  const adm = user!.role === 'admin'
  const stats: [string, number, string][] = [
    ['Đang làm bài', d.taking, '/de-thi'], [adm ? 'Đề thi' : 'Đề thi của tôi', d.exams, '/de-thi'], [adm ? 'Câu hỏi' : 'Câu hỏi của tôi', d.questions, '/cau-hoi'],
    ['Học sinh', d.students, '/tai-khoan'], ...(adm ? [['Giáo viên', d.teachers, '/tai-khoan'] as [string, number, string]] : []),
  ]
  return (
    <>
      <PageHead title="Tổng quan" sub={`Xin chào ${user!.full_name}`}><Link className="btn primary" to="/de-thi/moi"><Plus size={18} />Tạo đề thi</Link></PageHead>
      <div className="stats">{stats.map(([l, n, to]) => <Link key={l} to={to}><b>{n}</b><span>{l}</span></Link>)}</div>
      {d.asks > 0 && <div className="ask-bar"><p><b>Quản trị viên xin chia sẻ {d.asks} câu hỏi của thầy/cô</b> cho giáo viên khác dùng chung.</p><Link className="btn" to="/cau-hoi?chiase=wait">Xem và trả lời</Link></div>}
      {!d.questions && !d.exams && (
        <section className="panel"><h2>Bắt đầu trong ba bước</h2>
          <ol className="steps">
            <li><Link to={adm ? '/tai-khoan' : '/cau-hoi'}>{adm ? 'Nhập danh sách giáo viên, học sinh từ Excel' : 'Đưa câu hỏi vào ngân hàng'}</Link></li>
            <li><Link to={adm ? '/cau-hoi' : '/de-thi/moi'}>{adm ? 'Đưa câu hỏi vào ngân hàng' : 'Tạo đề thi, chọn câu hỏi và lớp'}</Link></li>
            <li>{adm ? 'Tạo đề thi, mở đề rồi phát mã QR cho học sinh' : 'Mở đề rồi trình chiếu mã QR cho học sinh'}</li>
          </ol></section>
      )}
      <section className="panel">
        <h2>Bài kiểm tra gần đây</h2>
        {!d.recent.length ? <Empty title="Chưa có học sinh làm bài">Kết quả sẽ hiện ở đây khi có học sinh vào làm.</Empty> : (
          <div className="table"><table>
            <thead><tr><th>Đề thi</th><th>Mã</th><th>Trạng thái</th><th className="num">Đang làm</th><th className="num">Đã nộp</th><th className="num">Điểm TB</th></tr></thead>
            <tbody>{d.recent.map((e: any) => (
              <tr key={e.id}><td><Link to={`/de-thi/${e.id}`}><strong>{e.title}</strong></Link><small>{e.subject}</small></td><td><code>{e.code}</code></td>
                <td><span className={'tag ' + e.status}>{STATUS[e.status]}</span></td><td className="num">{e.taking}</td><td className="num">{e.done}</td><td className="num">{fmtScore(e.avg)}</td></tr>))}</tbody>
          </table></div>)}
      </section>
    </>
  )
}
