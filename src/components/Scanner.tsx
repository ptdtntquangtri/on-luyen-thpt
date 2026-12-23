import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'

/** Quét QR bằng camera; không phụ thuộc BarcodeDetector nên chạy được cả trên iPhone. */
export default function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null), [err, setErr] = useState('')
  useEffect(() => {
    let stream: MediaStream | undefined, timer = 0, off = false
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })!
    const tick = () => {
      const v = video.current
      if (off || !v) return
      if (v.videoWidth) {
        const k = Math.min(1, 640 / v.videoWidth)
        canvas.width = v.videoWidth * k; canvas.height = v.videoHeight * k
        g.drawImage(v, 0, 0, canvas.width, canvas.height)
        const hit = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
        const code = hit?.data.match(/#\/thi\/([A-Za-z0-9]+)/)?.[1] ?? hit?.data.match(/^[A-Za-z0-9]{6}$/)?.[0]
        if (code) return onCode(code)
        if (hit) setErr('Mã QR này không phải mã bài kiểm tra.')
      }
      timer = window.setTimeout(tick, 200)
    }
    if (!navigator.mediaDevices) setErr('Trình duyệt không cho dùng camera. Em hãy nhập mã bài, hoặc quét bằng ứng dụng camera của điện thoại.')
    else navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      if (off) return s.getTracks().forEach((t) => t.stop())
      stream = s; video.current!.srcObject = s; video.current!.play().catch(() => {}); tick()
    }).catch(() => setErr('Chưa mở được camera. Hãy cho phép dùng camera, hoặc nhập mã bài.'))
    return () => { off = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [])
  return <div className="stack"><video ref={video} className="scan" muted playsInline /><p role="status">{err || 'Đưa mã QR vào giữa khung hình.'}</p></div>
}
