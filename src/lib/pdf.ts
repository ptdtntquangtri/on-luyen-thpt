// Đọc tệp PDF, vẽ trang và cắt ảnh từng câu, tất cả ngay trên máy giáo viên (tệp không gửi đi đâu)
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { analyse, colOf as colAt, type Cut, type Item, type Mark, type PageInfo, type Slice } from './pdfcut'

pdfjs.GlobalWorkerOptions.workerSrc = worker
export interface PdfPage extends PageInfo { k: number; canvas: HTMLCanvasElement } // k: số điểm ảnh trên một điểm PDF
const MAX_PAGES = 40

export async function readPdf(file: File, progress: (s: string) => void): Promise<{ pages: PdfPage[]; marks: Mark[]; hasText: boolean }> {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('Hãy chọn tệp PDF.')
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: new URL('pdfwasm/', document.baseURI).href })
  try {
    const doc = await task.promise.catch((e: Error) => { throw new Error(e.name === 'PasswordException' ? 'Tệp PDF có mật khẩu. Hãy bỏ mật khẩu rồi thử lại.' : 'Không mở được tệp PDF. Tệp có thể bị hỏng.') })
    if (doc.numPages > MAX_PAGES) throw new Error(`Tệp có ${doc.numPages} trang, tối đa là ${MAX_PAGES} trang. Hãy tách riêng phần đề.`)
    const raw: { w: number; h: number; items: Item[] }[] = [], draw: { k: number; canvas: HTMLCanvasElement }[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      progress(`Đang đọc trang ${n}/${doc.numPages}`)
      const page = await doc.getPage(n), v = page.getViewport({ scale: 1 }), k = Math.min(2, 2400 / Math.max(v.width, v.height))
      const canvas = document.createElement('canvas'), big = page.getViewport({ scale: k })
      canvas.width = Math.round(big.width); canvas.height = Math.round(big.height)
      await page.render({ canvas, viewport: big, background: '#fff' }).promise
      const items: Item[] = []
      for (const t of (await page.getTextContent()).items) {
        if (!('str' in t) || !t.str.trim()) continue
        const m = pdfjs.Util.transform(v.transform, t.transform)
        if (Math.abs(m[1]) > Math.abs(m[0])) continue // chữ xoay dọc (hình mờ, chú thích lề)
        items.push({ str: t.str, x: m[4], y: m[5], w: t.width, h: Math.hypot(m[2], m[3]) || t.height || 10 })
      }
      raw.push({ w: v.width, h: v.height, items }); draw.push({ k, canvas })
      page.cleanup()
    }
    const { pages, marks } = analyse(raw), full = pages.map((p, i) => ({ ...p, ...draw[i] }))
    for (const m of marks) m.y = above(full[m.page], m) ?? snap(full[m.page], m.col, m.y)
    return { pages: full, marks, hasText: raw.some((r) => r.items.length > 5) }
  } finally { task.destroy() }
}

const range = (p: PdfPage, col: number) => (p.cols === 1 ? [0, p.w] : col ? [p.mid, p.w] : [0, p.mid]).map((x) => Math.round(x * p.k))
const INK = 170 // độ sáng dưới mức này là có mực
/** Đếm điểm mực theo hàng và cột của một vùng */
function ink(c: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(x, y, w, h).data, rows = new Uint32Array(h), cols = new Uint32Array(w)
  for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i += 4) if (d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1 < INK) { rows[j]++; cols[k]++ }
  return { rows, cols }
}

/** Đi từ dòng chữ đầu câu lên tới khe trắng đầu tiên, để không xén phân số, số mũ, dấu căn nhô cao hơn dòng chữ */
function above(p: PdfPage, m: Mark): number | null {
  const h = m.h ?? 12, [x0, x1] = range(p, m.col), a = Math.max(0, Math.round((m.y - h * 2.5) * p.k)), b = Math.round((m.y + h * 0.3) * p.k)
  if (b - a < 4 || x1 <= x0) return null
  const { rows } = ink(p.canvas, x0, a, x1 - x0, b - a), low = Math.min(...rows) // đường kẻ dọc giữa hai cột có mực ở mọi hàng
  if (low > 6) return null
  for (let j = b - a - 1; j > 0; j--) if (rows[j] <= low && rows[j - 1] <= low) {
    const y = (a + j) / p.k, left = m.label?.seg.x
    // Đã leo qua cả dòng cuối của câu trước: hai câu dính nhau, không dùng cách này
    if (p.segs.some((s) => colAt(p, s.x) === m.col && s.y > y + 1 && s.y < m.y && (left == null || s.x < left + h * 3))) return null
    return Math.max(p.top, y)
  }
  return null
}

/** Dời vết cắt tới khe trắng gần nhất để không cắt ngang chữ */
export function snap(p: PdfPage, col: number, y: number, r = 7): number {
  const [x0, x1] = range(p, col), c = Math.round(y * p.k), a = Math.max(0, c - Math.round(r * p.k)), b = Math.min(p.canvas.height, c + Math.round(r * p.k))
  if (b - a < 2 || x1 <= x0) return y
  const { rows } = ink(p.canvas, x0, a, x1 - x0, b - a), low = Math.min(...rows) + 2
  let best = c - a
  for (let j = 0, d = 1e9; j < rows.length; j++) if (rows[j] <= low && Math.abs(j - (c - a)) < d) { d = Math.abs(j - (c - a)); best = j }
  return (a + best) / p.k
}

/** Che chữ "Câu 5." trong ảnh, vì web tự đánh số và thứ tự câu có thể được trộn. Không chắc chỗ thì để nguyên. */
function hideLabel(g: CanvasRenderingContext2D, p: PdfPage, m: Mark, dx: number, dy: number) {
  if (!m.label) return
  const { seg, len } = m.label, font = document.createElement('canvas').getContext('2d')!
  font.font = '700 20px "Times New Roman", serif'
  let left = seg.text.slice(0, len).replace(/\s/g, '').length, end = seg.x
  for (const it of seg.items) {
    const str = it.str.normalize('NFC'), n = str.replace(/\s/g, '').length
    if (left <= 0) break
    if (n <= left) { left -= n; end = it.x + it.w; continue }
    let j = 0; for (let c = 0; c < left; j++) if (/\S/.test(str[j])) c++
    end = it.x + it.w * font.measureText(str.slice(0, j)).width / font.measureText(str).width; left = 0
  }
  // Khe trắng gần vị trí ước tính nhất: đó là khoảng cách giữa "Câu 5." và nội dung
  const k = p.k, y = Math.max(0, Math.round((seg.y - seg.h * 0.95) * k)), h = Math.round(seg.h * 1.25 * k), x = Math.round(seg.x * k), w = Math.min(p.canvas.width - x, Math.round((end - seg.x + seg.h * 1.5) * k))
  if (w < 4) return
  const { cols } = ink(p.canvas, x, y, w, Math.min(h, p.canvas.height - y)), want = (end - seg.x) * k
  let cut = -1, d = seg.h * 0.6 * k
  for (let i = 0; i < w; i++) if (!cols[i]) {
    let j = i; while (j < w && !cols[j]) j++
    if (j - i >= seg.h * 0.13 * k) { const far = want < i ? i - want : want > j ? want - j : 0; if (far < d) { d = far; cut = i } }
    i = j
  }
  if (cut > 0) { g.fillStyle = '#fff'; g.fillRect(x - 2 - dx, y - dy, cut + 3, h) }
}

/** Có nét dọc liền dài trên 30% trang: đường ngăn hai cột, không phải viền bảng của một câu */
function tall(p: PdfPage, x: number) {
  const H = p.canvas.height, { rows } = ink(p.canvas, x, 0, 1, H)
  let run = 0
  for (let j = 0; j < H; j++) { run = rows[j] ? run + 1 : 0; if (run > H * 0.3) return true }
  return false
}

/** Cắt ảnh một câu: ghép các mảnh ở nhiều cột, nhiều trang; bỏ lề trắng */
export function cropCut(pages: PdfPage[], cut: Cut): string | null {
  const bits: { c: HTMLCanvasElement; x: number; y: number; w: number; h: number }[] = []
  cut.parts.forEach((part, pi) => part.forEach((s: Slice, si) => {
    const p = pages[s.page], [x0, x1] = range(p, s.col), y0 = Math.max(0, Math.round(s.y0 * p.k)), y1 = Math.min(p.canvas.height, Math.round(s.y1 * p.k)), w = x1 - x0, h = y1 - y0
    if (h < 4 || w < 4) return
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(p.canvas, x0, y0, w, h, 0, 0, w, h)
    if (pi === cut.parts.length - 1 && si === 0) hideLabel(g, p, cut.mark, x0, y0)
    let { rows, cols } = ink(c, 0, 0, w, h)
    // Đường kẻ dọc ngăn hai cột
    let line = false
    if (p.cols === 2) for (let i = 0; i < w; i++) if ((s.col ? i < w * 0.08 : i > w * 0.92) && ((cols[i] > h * 0.9 && h > 40) || (cols[i] > 30 && tall(p, x0 + i)))) { g.fillStyle = '#fff'; g.fillRect(i - 1, 0, 3, h); line = true }
    if (line) ({ rows, cols } = ink(c, 0, 0, w, h))
    let a = 0, b = h
    // Đường kẻ ngang của đầu trang, chân trang
    const rule = (from: number, step: number) => { let i = from; while (i >= 0 && i < h && !rows[i]) i += step; let j = i, wide = 0; while (j >= 0 && j < h && rows[j]) { wide = Math.max(wide, rows[j]); j += step } return Math.abs(j - i) <= 4 && wide > w * 0.6 ? j : null }
    if (si > 0) { const j = rule(0, 1); if (j != null) a = j }
    if (si < part.length - 1) { const j = rule(h - 1, -1); if (j != null) b = j }
    while (a < b && !rows[a]) a++
    while (b > a && !rows[b - 1]) b--
    if (b - a < 4) return
    ;({ cols } = ink(c, 0, a, w, b - a))
    let l = 0, r = w
    while (l < r && !cols[l]) l++
    while (r > l && !cols[r - 1]) r--
    bits.push({ c, x: l, y: a, w: r - l, h: b - a })
  }))
  if (!bits.length) return null
  const pad = 6, l = Math.min(...bits.map((b) => b.x)), r = Math.max(...bits.map((b) => b.x + b.w)), out = document.createElement('canvas')
  out.width = r - l + pad * 2; out.height = bits.reduce((y, b) => y + b.h + 10, -10) + pad * 2
  const g = out.getContext('2d', { willReadFrequently: true })!
  g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height)
  let y = pad
  for (const b of bits) { g.drawImage(b.c, b.x, b.y, b.w, b.h, pad + b.x - l, y, b.w, b.h); y += b.h + 10 }
  return encode(out)
}

/** Chọn cách nén nhẹ nhất: cả lớp tải đề cùng lúc nên mỗi câu chỉ nên vài chục KB */
function encode(c: HTMLCanvasElement): string {
  const g = c.getContext('2d', { willReadFrequently: true })!, im = g.getImageData(0, 0, c.width, c.height), d = im.data
  let color = 0
  for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 40) color++
  const list = [c.toDataURL('image/webp', 0.72)]
  if (color < d.length / 4 * 0.0005) { // chữ đen trên nền trắng: 8 mức xám là đủ nét
    for (let i = 0; i < d.length; i += 4) { const v = Math.round((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 36.43) * 36.43; d[i] = d[i + 1] = d[i + 2] = v }
    g.putImageData(im, 0, 0)
    list.push(c.toDataURL('image/webp', 1), c.toDataURL('image/png'))
  }
  const url = list.sort((a, b) => a.length - b.length)[0]
  if (url.length < 400000) return url
  const s = document.createElement('canvas'), q = 0.75
  s.width = Math.round(c.width * q); s.height = Math.round(c.height * q)
  const t = s.getContext('2d')!; t.imageSmoothingQuality = 'high'; t.drawImage(c, 0, 0, s.width, s.height)
  if (s.width < 150) throw new Error('Ảnh của một câu quá lớn. Hãy thêm vết cắt để chia nhỏ.')
  return encode(s)
}
