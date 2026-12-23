import type { QType } from './api'

export const TYPES: Record<QType, { name: string; part: string; short: string }> = {
  mcq: { name: 'Nhiều phương án', part: 'Phần I. Trắc nghiệm nhiều phương án lựa chọn', short: 'Phần I' },
  tf: { name: 'Đúng / Sai', part: 'Phần II. Trắc nghiệm đúng sai', short: 'Phần II' },
  short: { name: 'Trả lời ngắn', part: 'Phần III. Trắc nghiệm trả lời ngắn', short: 'Phần III' },
}
export const GUIDE: Record<QType, string> = {
  mcq: 'Mỗi câu chọn một phương án đúng nhất.',
  tf: 'Trong mỗi ý a), b), c), d), chọn Đúng hoặc Sai. Điểm mỗi câu tăng theo số ý trả lời đúng.',
  short: 'Nhập kết quả vào ô trả lời. Có thể dùng dấu phẩy hoặc dấu chấm cho số thập phân.',
}
export const QTYPES: QType[] = ['mcq', 'tf', 'short']
export const LEVELS = ['', 'Biết', 'Hiểu', 'Vận dụng']
export const ROLES = { admin: 'Quản trị viên', teacher: 'Giáo viên', student: 'Học sinh' }
export const ABC = 'ABCDEF'
export const STATUS = { draft: 'Bản nháp', open: 'Đang mở', closed: 'Đã đóng' } as Record<string, string>
export const SHOW = {
  review_after_close: 'Điểm, câu đúng sai; đáp án khi đóng đề', review: 'Điểm, câu đúng sai và đáp án ngay',
  score: 'Chỉ điểm, không xem chi tiết', none: 'Không công bố điểm',
} as Record<string, string>

export const fmtScore = (n: number | null | undefined) => (n == null ? '–' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 }))
export const fmtTime = (s?: string | null) =>
  s ? new Date(s).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '–'
export const clock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), p = (x: number) => String(x).padStart(2, '0')
  return (h ? h + ':' : '') + p(Math.floor((s % 3600) / 60)) + ':' + p(s % 60)
}
/** ISO <-> ô nhập datetime-local (giờ địa phương) */
export const toLocal = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null)

export const examLink = (code: string) => `${location.origin}${location.pathname}#/thi/${code}`

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
const rand = (n: number, abc: string) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => abc[x % abc.length]).join('')
export const makePassword = () => rand(8, 'abcdefghjkmnpqrstuvwxyz23456789')
/** "Nguyễn Văn An" -> "an.nv" + 4 số */
export const usernameSuffix = () => rand(4, '0123456789')
export const makeUsername = (name: string, suffix = usernameSuffix()) => {
  const w = plain(name).replace(/[^a-z ]/g, '').split(/\s+/).filter(Boolean)
  return `${w.at(-1) ?? 'hs'}.${w.slice(0, -1).map((x) => x[0]).join('')}${suffix}`
}

/** Thu nhỏ ảnh ngay trên trình duyệt để đề tải nhanh khi cả lớp vào cùng lúc. Nhiều ảnh được ghép dọc thành một. */
export async function shrinkImage(files: Blob[]): Promise<string> {
  const bmps = await Promise.all(files.map((f) => createImageBitmap(f))).catch(() => { throw new Error('Không đọc được ảnh này. Hãy dùng ảnh JPG hoặc PNG.') })
  for (const [max, q] of [[1000, 0.85], [800, 0.75], [600, 0.6]]) {
    const w = Math.max(...bmps.map((b) => b.width)), h = bmps.reduce((y, b) => y + b.height + 12, -12)
    const k = Math.min(1, max / w, (max * 1.6) / h), c = document.createElement('canvas')
    c.width = Math.round(w * k); c.height = Math.round(h * k)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); 
    let y = 0
    for (const b of bmps) { g.drawImage(b, 0, y * k, b.width * k, b.height * k); y += b.height + 12 }
    const url = c.toDataURL('image/webp', q)
    if (url.length < 250000) return url
  }
  throw new Error('Ảnh quá lớn. Hãy cắt bớt rồi thử lại.')
}

export async function saveExcel(name: string, header: string[], rows: (string | number | null)[][]) {
  const { default: write } = await import('write-excel-file/browser')
  await write([
    header.map((value) => ({ value, fontWeight: 'bold' as const })),
    ...rows.map((r) => r.map((v) => (v == null ? null : { value: v, type: (typeof v === 'number' ? Number : String) as any }))),
  ], { columns: header.map((h, i) => ({ width: Math.min(40, Math.max(h.length, ...rows.slice(0, 50).map((r) => String(r[i] ?? '').length)) + 3) })) }).toFile(name)
}
export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export async function readSheetRaw(file: File): Promise<unknown[][]> {
  const { readSheet } = await import('read-excel-file/browser')
  return readSheet(file).catch(() => { throw new Error('Không mở được tệp Excel. Hãy lưu lại dạng .xlsx rồi thử lại.') })
}
export async function readExcel(file: File): Promise<string[][]> {
  return (await readSheetRaw(file)).map((r) => r.map((c) => (c == null ? '' : String(c).trim())))
}

