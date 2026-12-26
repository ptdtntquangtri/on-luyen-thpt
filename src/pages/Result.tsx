import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { rpc, type Answers, type PaperQ } from '../lib/api'
import { fmtScore, fmtTime, TYPES } from '../lib/util'
import { AnswerSheet, numbering, Paper } from '../components/question'
import { Empty, Failed, Loading, useLoad } from '../components/ui'
import { useAuth } from '../App'

const praise = (s: number) => s >= 8 ? 'Rất tốt, hãy giữ vững phong độ.' : s >= 6.5 ? 'Khá tốt. Xem lại các câu sai để lên mức cao hơn.'
  : s >= 5 ? 'Đạt yêu cầu. Hãy tập trung vào những phần còn yếu.' : 'Chưa đạt. Đọc kỹ phần sai rồi luyện lại, em sẽ tiến bộ.'

export default function Result() {
  const { id } = useParams(), nav = useNavigate(), { user } = useAuth(), student = user!.role === 'student'
  const { data: r, error, reload } = useLoad(() => rpc('get_review', { p_id: id }, { retries: 3 }), [id])
  const [only, setOnly] = useState(false)
  const qs = r?.questions as PaperQ[] | null | undefined
  const answers = useMemo(() => Object.fromEntries((qs ?? []).filter((q) => q.given != null).map((q) => [q.id, q.given])) as Answers, [qs])
  if (error) return <Failed error={error} retry={reload} />
  if (!r) return <Loading />
  const n = { right: 0, part: 0, wrong: 0, blank: 0 }
  for (const q of qs ?? []) n[q.ratio === 1 ? 'right' : (q.ratio ?? 0) > 0 ? 'part' : q.given == null ? 'blank' : 'wrong']++
  const score = r.score == null ? null : Number(r.score)
  return (
    <>
      <button className="btn link" onClick={() => (student ? nav('/') : nav(-1))}><ArrowLeft size={18} />{student ? 'Về trang chính' : 'Quay lại'}</button>
      <section className="result">
        <div className="grade"><b>{fmtScore(score)}</b><span>{score == null ? 'chưa công bố' : 'điểm / 10'}</span></div>
        <div>
          <h1>{r.title}</h1>
          <p className="muted">{r.subject} · {r.student}{r.class && ` · ${r.class}`} · lần {r.no}</p>
          <p>Đã nộp lúc {fmtTime(r.submitted_at)}, trả lời {r.answered}/{r.total} câu, làm trong {Math.max(1, Math.round((+new Date(r.submitted_at) - +new Date(r.started_at)) / 60000))} phút.</p>
          {r.forced && <p className="notice">Bài được thu tự động vì rời màn hình {r.blur_count} lần.{r.hold && <> Nếu do sự cố máy hoặc mạng, em có thể xin thầy cô cho vào làm lại. <Link className="btn primary ask-back" to={`/bai/${id}`}>Xin vào làm lại</Link></>}</p>}
          {qs && <p className="tally"><span className="mark right">{n.right} câu đúng</span>{n.part > 0 && <span className="mark part">{n.part} câu đúng một phần</span>}<span className="mark wrong">{n.wrong} câu sai</span>{n.blank > 0 && <span className="mark">{n.blank} câu bỏ trống</span>}</p>}
          {student && score != null && <p><b>{praise(score)}</b></p>}
        </div>
        {qs && <ul className="by-part">{numbering(qs).map((p) => {
          const pct = Math.round((100 * p.items.reduce((s, x) => s + Number(x.q.ratio ?? 0), 0)) / p.items.length)
          return <li key={p.type}><span>{TYPES[p.type].name}</span><progress max={100} value={pct} aria-label={TYPES[p.type].name} /><b>{pct}%</b></li>
        })}</ul>}
      </section>
      {!qs && r.hold ? <Empty title="Lượt thi đang diễn ra">Điểm và câu đúng, câu sai của em sẽ hiện ở đây sau khi thầy cô công bố kết quả.</Empty> : !qs ? <Empty title="Bài này không mở chi tiết">Thầy cô không công bố câu đúng, câu sai của bài này.</Empty> : (
        // Lọc câu sai bằng CSS để giữ nguyên số thứ tự câu
        <div className={'exam-grid' + (only ? ' only-wrong' : '')}>
          <div>
            {r.full === false && <p className="notice">Em xem được câu nào đúng, câu nào sai. Đáp án đúng và lời giải sẽ mở khi thầy cô đóng bài kiểm tra.</p>}
            <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Chỉ hiện câu chưa đúng hoàn toàn</label>
            <Paper questions={qs} answers={answers} review />
          </div>
          <aside className="sheet-side"><h2>Phiếu trả lời</h2><AnswerSheet questions={qs} answers={answers} review /></aside>
        </div>
      )}
    </>
  )
}
