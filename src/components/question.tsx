import { memo, useMemo, useState } from 'react'
import katex from 'katex'
import { Bookmark, Check, X, ZoomIn } from 'lucide-react'
import type { Answer, Answers, PaperQ } from '../lib/api'
import { ABC, GUIDE, QTYPES, TYPES } from '../lib/util'
import { Modal } from './ui'

/** Văn bản có công thức LaTeX đặt giữa $...$ hoặc $$...$$ */
export const MathText = memo(function MathText({ text }: { text: string }) {
  const parts = useMemo(() => text.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/).map((s, i) => {
    if (i % 2 === 0) return s
    const block = s.startsWith('$$')
    // KaTeX tự mã hóa đầu vào và không cho chạy HTML tùy ý (trust mặc định tắt).
    const html = katex.renderToString(s.slice(block ? 2 : 1, block ? -2 : -1), { displayMode: block, throwOnError: false })
    return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />
  }), [text])
  return <span className="mt">{parts}</span>
})

/** Ảnh cắt từ đề PDF: hiện cỡ chữ gần như văn bản thường; điện thoại hẹp thì bấm để xem lớn */
export function PicQuestion({ src, text, no }: { src: string; text: string; no: number }) {
  const [w, setW] = useState(0), [small, setSmall] = useState(false), [zoom, setZoom] = useState(false)
  const fit = (el: HTMLImageElement) => { const n = Math.round(el.naturalWidth / 1.5); setW(n); setSmall((el.parentElement?.clientWidth ?? n) < n * 0.8) }
  return <div className="q-pic">
    <img src={src} alt={text || `Nội dung câu ${no}`} style={w ? { width: w } : undefined} onLoad={(e) => fit(e.currentTarget)} />
    {small && <button type="button" className="btn" onClick={() => setZoom(true)}><ZoomIn size={18} />Phóng to câu {no}</button>}
    {zoom && <Modal wide title={`Câu ${no}`} onClose={() => setZoom(false)}><div className="q-zoom"><img src={src} alt={text || `Nội dung câu ${no}`} style={{ width: w }} /></div></Modal>}
  </div>
}

/** Số thứ tự câu được đánh lại trong từng phần, như đề của Bộ GD&ĐT */
export function numbering(qs: PaperQ[]) {
  return QTYPES.map((type) => ({ type, items: qs.filter((q) => q.type === type).map((q, i) => ({ q, no: i + 1 })) })).filter((p) => p.items.length)
}
export const isDone = (q: PaperQ, a?: Answer | null) =>
  a == null ? false : q.type === 'tf' ? (a as (boolean | null)[]).every((x) => x != null) : q.type === 'short' ? a !== '' : true

interface QProps {
  q: PaperQ; no: number; value?: Answer | null; onChange?: (id: number, v: Answer | null) => void
  review?: boolean; flagged?: boolean; onFlag?: (id: number) => void
}
export const QuestionCard = memo(function QuestionCard({ q, no, value, onChange, review, flagged, onFlag }: QProps) {
  const lock = !onChange, name = `q${q.id}`
  const keyed = q.answer != null // chưa mở đáp án thì chỉ biết câu đúng hay sai
  const verdict = review && q.ratio != null ? (q.ratio === 1 ? 'right' : q.ratio > 0 ? 'part' : 'wrong') : ''
  return (
    <article className={'q ' + verdict} id={name} aria-label={`${TYPES[q.type].short}, câu ${no}`}>
      <div className="q-head">
        <strong>Câu {no}</strong>
        {verdict && <span className={'mark ' + verdict}>{verdict === 'right' ? 'Đúng' : verdict === 'part' ? `Đúng một phần (${Math.round(q.ratio! * 100)}% điểm)` : value == null ? 'Bỏ trống' : 'Sai'}</span>}
        {onFlag && (
          <button className={'flag' + (flagged ? ' on' : '')} aria-pressed={!!flagged} onClick={() => onFlag(q.id)}>
            <Bookmark size={16} fill={flagged ? 'currentColor' : 'none'} />{flagged ? 'Sẽ xem lại' : 'Xem lại sau'}
          </button>
        )}
      </div>
      {q.pic && q.image ? <PicQuestion src={q.image} text={q.content} no={no} /> : <><div className="q-text"><MathText text={q.content} /></div>
      {q.image && <img className="q-img" src={q.image} alt={`Hình minh họa câu ${no}`} />}</>}

      {q.type === 'mcq' && (
        <div className={'opts' + (q.pic ? ' pic' : '')} role="radiogroup" aria-label={`Phương án câu ${no}`}>
          {q.options.map((o, i) => {
            const on = value === i, good = review && (keyed ? q.answer === i : on && q.ratio === 1), bad = review && on && !good
            return (
              <label key={i} className={'opt' + (on ? ' on' : '') + (good ? ' good' : '') + (bad ? ' bad' : '')}>
                <input type="radio" name={name} checked={on} disabled={lock} onChange={() => onChange?.(q.id, i)} />
                <b className="bubble">{ABC[i]}</b>{!q.pic && <MathText text={o} />}
                {good && <Check className="tick" size={18} aria-label="Đáp án đúng" />}{bad && <X className="tick" size={18} aria-label="Em chọn sai" />}
              </label>
            )
          })}
        </div>
      )}

      {q.type === 'tf' && (
        <div className={'tf' + (q.pic ? ' pic' : '')}>
          {q.options.map((o, i) => {
            const cur = (value as (boolean | null)[] | undefined)?.[i] ?? null
            return (
              <div className="tf-row" key={i} role="radiogroup" aria-label={`Ý ${'abcd'[i]}`}>
                <span className="tf-label">{'abcd'[i]})</span><div className="tf-text">{!q.pic && <MathText text={o} />}</div>
                <div className="tf-pick">
                  {[true, false].map((v) => {
                    const on = cur === v, sure = review && (keyed || q.ratio === 1), good = sure && (keyed ? q.answer[i] === v : on), bad = sure && on && !good
                    return (
                      <label key={String(v)} className={'pill' + (on ? ' on' : '') + (good ? ' good' : '') + (bad ? ' bad' : '')}>
                        <input type="radio" name={`${name}-${i}`} checked={on} disabled={lock} onChange={() => {
                          const next = [0, 1, 2, 3].map((k) => (value as (boolean | null)[] | undefined)?.[k] ?? null)
                          next[i] = v
                          onChange?.(q.id, next)
                        }} />{v ? 'Đúng' : 'Sai'}
                      </label>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {q.type === 'short' && (
        <div className="q-short">
          <label>Trả lời
            <input className={review ? (q.ratio === 1 ? 'good' : 'bad') : ''} value={(value as string) ?? ''} readOnly={lock} maxLength={60}
              autoComplete="off" placeholder={review ? 'Bỏ trống' : 'Nhập đáp án'} onChange={(e) => onChange?.(q.id, e.target.value || null)} />
          </label>
          {review && keyed && q.ratio !== 1 && <span className="key">Đáp án: <b>{(q.answer as string[]).join(' hoặc ')}</b></span>}
        </div>
      )}
      {review && q.explanation && <div className="explain"><b>Lời giải</b><MathText text={q.explanation} /></div>}
    </article>
  )
})

/** Toàn bộ đề, chia theo phần */
export function Paper({ questions, answers, onChange, review, flags, onFlag }: {
  questions: PaperQ[]; answers: Answers; onChange?: QProps['onChange']; review?: boolean; flags?: Set<number>; onFlag?: (id: number) => void
}) {
  const parts = useMemo(() => numbering(questions), [questions])
  return (
    <div className="paper">
      {parts.map((p) => (
        <section key={p.type}>
          <header className="part"><h2>{TYPES[p.type].part}</h2>{!review && <p>{GUIDE[p.type]}</p>}</header>
          {p.items.map(({ q, no }) => (
            <QuestionCard key={q.id} q={q} no={no} value={answers[q.id]} onChange={onChange} review={review} flagged={flags?.has(q.id)} onFlag={onFlag} />
          ))}
        </section>
      ))}
    </div>
  )
}

export const jumpTo = (id: number) => {
  const el = document.getElementById(`q${id}`)
  el?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
}

/** Phiếu trả lời trắc nghiệm: vừa là mục lục câu hỏi, vừa giúp học sinh quen phiếu thi thật */
export const AnswerSheet = memo(function AnswerSheet({ questions, answers, flags, review, onJump }: {
  questions: PaperQ[]; answers: Answers; flags?: Set<number>; review?: boolean; onJump?: () => void
}) {
  const go = (id: number) => { onJump?.(); setTimeout(() => jumpTo(id), onJump ? 60 : 0) }
  return (
    <div className="sheet">
      {numbering(questions).map((p) => (
        <div key={p.type} className={'sheet-part ' + p.type}>
          <h3>{TYPES[p.type].short}</h3>
          <div className="sheet-grid">
            {p.items.map(({ q, no }) => {
              const a = answers[q.id], v = review ? (q.ratio === 1 ? ' right' : (q.ratio ?? 0) > 0 ? ' part' : ' wrong') : ''
              return (
                <button key={q.id} className={'sheet-row' + (flags?.has(q.id) ? ' flagged' : '') + v} onClick={() => go(q.id)}
                  aria-label={`Đến ${TYPES[p.type].short} câu ${no}, ${isDone(q, a) ? 'đã trả lời' : 'chưa trả lời xong'}`}>
                  <b>{no}</b>
                  {q.type === 'mcq' && q.options.map((_, i) => <i key={i} className={'dot' + (a === i ? ' on' : '')}>{ABC[i]}</i>)}
                  {q.type === 'tf' && q.options.map((_, i) => {
                    const x = (a as (boolean | null)[] | undefined)?.[i]
                    return <i key={i} className={'cell' + (x != null ? ' on' : '')}>{x == null ? 'abcd'[i] : x ? 'Đ' : 'S'}</i>
                  })}
                  {q.type === 'short' && <i className={'box' + (a ? ' on' : '')}>{(a as string) || ''}</i>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
})
