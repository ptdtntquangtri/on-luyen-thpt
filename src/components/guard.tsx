// Giám sát màn hình làm bài. Trình duyệt không cho trang web khóa máy, nên cách làm là:
// bắt buộc toàn màn hình (máy nào hỗ trợ), che đề ngay khi rời đi, đếm và báo từng lần, chặn sao chép và in.
import { useEffect, useRef, useState } from 'react'
import { Maximize, ShieldAlert } from 'lucide-react'

// iPhone không có toàn màn hình cho trang web; iPad tự thoát toàn màn hình khi gõ phím nên cũng không bắt buộc
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1)
const canFull = () => !apple && !!document.fullscreenEnabled

/** Phải gọi ngay trong lúc bấm nút. Máy từ chối thì vẫn cho làm bài, chỉ không bắt buộc toàn màn hình. */
export async function enterFull() {
  if (!canFull() || document.fullscreenElement) return
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    await (navigator as any).keyboard?.lock?.(['Escape']) // Chrome, Edge: phải giữ Esc mới thoát, tránh thoát nhầm
  } catch { /* trình duyệt trong ứng dụng khác thường không cho */ }
}
export const exitFull = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}) }

const BLUR_WAIT = 1500 // mất tiêu điểm thoáng qua (thông báo hệ thống...) chưa tính là rời đi

/** onLeave: ghi nhận một lần rời đi, trả về true nếu bài bị thu luôn. */
export function Guard({ max, count, ended, onLeave, onCover }: { max: number; count: number; ended: () => boolean; onLeave: () => boolean; onCover: (v: boolean) => void }) {
  const [veil, setVeil] = useState<'' | 'enter' | 'left'>(() => (canFull() && !document.fullscreenElement ? 'enter' : ''))
  const now = useRef(veil), full = useRef(!!document.fullscreenElement), box = useRef<HTMLDialogElement>(null)
  const show = (v: typeof veil) => { now.current = v; setVeil(v) }

  useEffect(() => {
    let t = 0, lock: any
    const awake = () => { if (!document.hidden) (navigator as any).wakeLock?.request('screen').then((l: any) => { lock = l }, () => {}) } // giữ màn hình sáng, tránh tự khóa rồi bị tính là rời đi
    const leave = () => { clearTimeout(t); if (ended() || now.current) return; onCover(true); if (!onLeave()) show('left') }
    const vis = () => (document.hidden ? leave() : awake())
    const blur = () => { if (ended() || now.current) return; onCover(true); clearTimeout(t); t = window.setTimeout(() => (document.hasFocus() ? onCover(false) : leave()), BLUR_WAIT) }
    const focus = () => { clearTimeout(t); if (!now.current) onCover(false) }
    const fs = () => { if (document.fullscreenElement) full.current = true; else if (full.current) { full.current = false; leave() } }
    const stop = (e: Event) => e.preventDefault()
    const keys = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && /^[psu]$/i.test(e.key)) e.preventDefault() }
    const block = ['copy', 'cut', 'paste', 'contextmenu', 'dragstart']
    awake(); if (now.current) onCover(true)
    document.addEventListener('visibilitychange', vis); document.addEventListener('fullscreenchange', fs)
    addEventListener('blur', blur); addEventListener('focus', focus); addEventListener('keydown', keys)
    block.forEach((k) => document.addEventListener(k, stop))
    return () => {
      clearTimeout(t); lock?.release?.().catch(() => {})
      document.removeEventListener('visibilitychange', vis); document.removeEventListener('fullscreenchange', fs)
      removeEventListener('blur', blur); removeEventListener('focus', focus); removeEventListener('keydown', keys)
      block.forEach((k) => document.removeEventListener(k, stop))
    }
  }, [])
  useEffect(() => { if (veil && !box.current!.open) box.current!.showModal() }, [veil])

  if (!veil) return null
  const back = async () => { await enterFull(); full.current = !!document.fullscreenElement; show(''); onCover(false) }
  const left = max - count
  return (
    <dialog ref={box} className="modal small veil" aria-label="Giám sát màn hình" onCancel={(e) => e.preventDefault()} onClose={() => { if (now.current) box.current?.showModal() }}>
      {veil === 'enter' ? <>
        <Maximize size={38} />
        <h2>Bài làm ở chế độ toàn màn hình</h2>
        <p>Em không chuyển tab, không mở ứng dụng khác và không thoát toàn màn hình cho đến khi nộp bài.</p>
        <p>{max ? <>Rời màn hình đến <b>lần thứ {max}</b> thì bài sẽ tự nộp.</> : 'Mỗi lần rời màn hình đều được báo cho thầy cô.'}{count > 0 && <> Em đã rời <b>{count} lần</b>.</>}</p>
        <button className="btn primary big" autoFocus onClick={back}>Vào làm bài</button>
      </> : <>
        <ShieldAlert size={44} />
        <h2>Em vừa rời màn hình làm bài</h2>
        <p>Đây là lần thứ <b>{count}{max ? `/${max}` : ''}</b> và đã được báo cho thầy cô.</p>
        <p>{max ? left === 1 ? <b>Rời thêm một lần nữa, bài sẽ tự nộp ngay.</b> : <>Đến lần thứ {max}, bài sẽ tự nộp.</> : 'Hãy ở lại trang này đến khi nộp bài.'} Đồng hồ vẫn đang chạy.</p>
        <button className="btn primary big" autoFocus onClick={back}>Quay lại làm bài</button>
      </>}
    </dialog>
  )
}
