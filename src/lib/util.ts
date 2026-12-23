import type { QType, Question } from './api'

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
  review_after_close: 'Điểm ngay, đáp án sau khi đóng đề', review: 'Điểm và đáp án ngay sau khi nộp',
  score: 'Chỉ điểm, không xem đáp án', none: 'Không công bố điểm',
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

/** Thu nhỏ ảnh ngay trên trình duyệt để đề tải nhanh khi cả lớp vào cùng lúc. */
export async function shrinkImage(file: File): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('Không đọc được ảnh này. Hãy dùng ảnh JPG hoặc PNG.') })
  for (const [max, q] of [[1000, 0.85], [800, 0.75], [600, 0.6]]) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height)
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
export async function readExcel(file: File): Promise<string[][]> {
  const { readSheet } = await import('read-excel-file/browser')
  return (await readSheet(file)).map((r) => r.map((c) => (c == null ? '' : String(c).trim())))
}

export type Parsed = Pick<Question, 'type' | 'content' | 'options' | 'answer' | 'explanation'> & { error?: string }
/**
 * Tách câu hỏi từ văn bản dán từ Word:
 *   Câu 1. ...  A. ... B. ... C. ... D. ...   Đáp án: B
 *   Câu 2. ...  a) ... b) ... c) ... d) ...   Đáp án: Đ S Đ S
 *   Câu 3. ...                                Đáp án: 12,5
 * Dấu * trước phương án (*B. ...) cũng được hiểu là đáp án đúng.
 */
export function parseQuestions(text: string): Parsed[] {
  const blocks = ('\n' + text.normalize('NFC').replace(/\r/g, '').replace(/\u00a0/g, ' ')).split(/\n\s*Câu\s+\d+\s*[.:)]\s*/i).slice(1)
  return blocks.map((raw): Parsed => {
    let b = raw, explanation = '', key = ''
    const ex = b.match(/\n\s*(?:Lời giải|Hướng dẫn(?: giải)?|Giải thích)\s*[:.]?\s*([\s\S]*)$/i)
    if (ex) { explanation = ex[1].trim(); b = b.slice(0, ex.index) }
    const ka = b.match(/(?:^|\n)\s*Đáp án\s*[:.]?\s*(.+)/i)
    if (ka) { key = ka[1].trim(); b = b.replace(ka[0], '') }
    // Tìm lần lượt các nhãn theo thứ tự, ở đầu dòng hoặc sau khoảng trắng
    const pick = (labels: string[], close: string) => {
      const pos: { at: number; end: number; star: boolean }[] = []
      let from = 0
      for (const l of labels) {
        const m = new RegExp(`(^|\\s)(\\*?)${l}${close}\\s*`, 'g'); m.lastIndex = from
        const r = m.exec(b)
        if (!r) break
        pos.push({ at: r.index, end: m.lastIndex, star: r[2] === '*' }); from = m.lastIndex
      }
      return pos
    }
    const cut = (p: ReturnType<typeof pick>) => p.map((x, i) => b.slice(x.end, p[i + 1]?.at).trim())
    const tf = pick(['a', 'b', 'c', 'd'], '\\)')
    if (tf.length === 4) {
      // Bỏ nhãn ý trong đáp án kiểu "a) Đ, b) S, c) Đ, d) S"
      const bare = /a\s*[).:-]/i.test(key) ? key.replace(/(^|[^\p{L}])[a-d]\s*[).:-]/giu, '$1') : key
      const marks = [...bare.toUpperCase().replace(/ĐÚNG/g, 'Đ').replace(/SAI/g, 'S').replace(/[^ĐDTSF]/g, '')]
      const starred = tf.some((x) => x.star)
      const answer = starred ? tf.map((x) => x.star) : marks.map((m) => 'ĐDT'.includes(m))
      return { type: 'tf', content: b.slice(0, tf[0].at).trim(), options: cut(tf), answer, explanation,
        error: answer.length === 4 ? undefined : 'Cần đáp án cho đủ 4 ý, ví dụ: Đ S Đ S' }
    }
    const mc = pick(['A', 'B', 'C', 'D', 'E', 'F'], '[.)]')
    if (mc.length >= 2) {
      const star = mc.findIndex((x) => x.star), answer = star >= 0 ? star : /^[A-F]\b/i.test(key) ? ABC.indexOf(key[0].toUpperCase()) : -1
      return { type: 'mcq', content: b.slice(0, mc[0].at).trim(), options: cut(mc), answer, explanation,
        error: answer >= 0 && answer < mc.length ? undefined : 'Chưa có đáp án đúng' }
    }
    return { type: 'short', content: b.trim(), options: [], answer: key.split(/\s*[|;]\s*/).filter(Boolean), explanation, error: key ? undefined : 'Chưa có đáp án' }
  }).map((q) => ({ ...q, error: !q.content ? 'Thiếu nội dung câu hỏi' : q.options.some((o) => !o) ? 'Có phương án để trống' : q.error }))
}
