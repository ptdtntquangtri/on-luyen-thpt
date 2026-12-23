import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'

// ---- Thông báo nhỏ và hộp xác nhận, gọi được từ mọi nơi
type Toast = { id: number; msg: string; bad: boolean }
type Ask = { title: string; body?: string; ok: string; danger?: boolean; done: (v: boolean) => void }
let pushToast = (_m: string, _b: boolean) => {}
let pushAsk = (_a: Ask) => {}
export const toast = (msg: string) => pushToast(msg, false)
export const toastError = (e: unknown) => pushToast(e instanceof Error ? e.message : String(e), true)
export const ask = (title: string, body: string, ok: string, danger = false) =>
  new Promise<boolean>((done) => pushAsk({ title, body, ok, danger, done }))

export function Overlays() {
  const [list, setList] = useState<Toast[]>([])
  const [q, setQ] = useState<Ask | null>(null)
  useEffect(() => {
    let n = 0
    pushToast = (msg, bad) => {
      const id = ++n
      setList((l) => [...l.slice(-2), { id, msg, bad }])
      setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), bad ? 6000 : 3000)
    }
    pushAsk = setQ
  }, [])
  const close = (v: boolean) => { q?.done(v); setQ(null) }
  return (
    <>
      {q && (
        <Modal title={q.title} onClose={() => close(false)} small footer={<>
          <button className="btn" onClick={() => close(false)}>Hủy</button>
          <button className={'btn ' + (q.danger ? 'danger' : 'primary')} autoFocus onClick={() => close(true)}>{q.ok}</button>
        </>}><p className="pre">{q.body}</p></Modal>
      )}
      <div className="toasts" role="status" aria-live="polite">
        {list.map((t) => <div key={t.id} className={'toast' + (t.bad ? ' bad' : '')}>{t.msg}</div>)}
      </div>
    </>
  )
}

export function Modal({ title, children, footer, onClose, small, wide }: {
  title: string; children: ReactNode; footer?: ReactNode; onClose: () => void; small?: boolean; wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} className={'modal' + (small ? ' small' : wide ? ' wide' : '')} aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose() }}>
      <header><h2>{title}</h2><button className="icon" onClick={onClose} aria-label="Đóng"><X size={20} /></button></header>
      <div className="modal-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  )
}

export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
)
export const Loading = () => <div className="loading" role="status"><i /><i /><i /><span className="sr">Đang tải</span></div>
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty"><strong>{title}</strong>{children && <div>{children}</div>}</div>
)
export const Failed = ({ error, retry }: { error: string; retry: () => void }) => (
  <Empty title={error}><button className="btn" onClick={retry}>Thử lại</button></Empty>
)
export const PageHead = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => (
  <div className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="actions">{children}</div></div>
)
export function Pager({ page, size, total, set }: { page: number; size: number; total: number; set: (n: number) => void }) {
  if (total <= size) return null
  return (
    <div className="pager">
      <button className="icon" disabled={!page} onClick={() => set(page - 1)} aria-label="Trang trước"><ChevronLeft size={18} /></button>
      <span>{page * size + 1}–{Math.min(total, (page + 1) * size)} trong {total}</span>
      <button className="icon" disabled={(page + 1) * size >= total} onClick={() => set(page + 1)} aria-label="Trang sau"><ChevronRight size={18} /></button>
    </div>
  )
}

/** Tải dữ liệu; bỏ qua kết quả cũ khi điều kiện lọc đã đổi. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const me = ++seq.current
    try {
      const d = await fn()
      if (me === seq.current) { setData(d); setError('') }
    } catch (e) { if (me === seq.current) setError((e as Error).message) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { reload(); return () => { seq.current++ } }, [reload])
  return { data, error, reload, setData }
}
/** Chạy thao tác, khóa nút trong lúc chờ, báo lỗi nếu có. */
export function useBusy() {
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try { await fn() } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return [busy, run] as const
}
