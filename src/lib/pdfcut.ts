// Nhận biết từng câu trong đề PDF từ vị trí chữ. Chỉ tính toán, không đụng tới trình duyệt nên kiểm thử được riêng.
// Đơn vị: điểm PDF, gốc ở góc trên bên trái trang. "Dòng chảy" của đề: trang -> cột -> từ trên xuống.
import type { QType } from './api'

export interface Item { str: string; x: number; y: number; w: number; h: number } // y: chân chữ
export interface Seg { text: string; x: number; x2: number; y: number; h: number; items: Item[] }
export interface PageInfo { w: number; h: number; segs: Seg[]; cols: 1 | 2; mid: number; top: number; bottom: number }
/** Vết cắt. q: bắt đầu một câu; stop: phần không lấy (tiêu đề, HẾT); lead: dữ kiện dùng chung cho `n` câu ngay sau */
export interface Mark { id: number; kind: 'q' | 'stop' | 'lead'; page: number; col: number; y: number; h?: number; no?: number; n?: number; type?: QType; label?: { seg: Seg; len: number } }
export interface Slice { page: number; col: number; y0: number; y1: number }

/** Ghép các mẩu chữ thành đoạn liền nhau trên cùng một dòng; khoảng trống lớn (cột, tab) thì tách đoạn */
export function segments(items: Item[]): Seg[] {
  const lines: Item[][] = []
  for (const it of items.filter((i) => i.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const l = lines.slice(-4).find((l) => Math.abs(l[0].y - it.y) < 0.35 * Math.max(l[0].h, it.h))
    if (l) l.push(it); else lines.push([it])
  }
  const out: Seg[] = []
  for (const l of lines) {
    let s: Seg | null = null
    for (const it of l.sort((a, b) => a.x - b.x)) {
      const gap = s ? it.x - s.x2 : 0
      if (!s || gap > 1.3 * Math.max(s.h, it.h)) out.push(s = { text: it.str, x: it.x, x2: it.x + it.w, y: it.y, h: it.h, items: [it] })
      else { s.text += (gap > 0.15 * it.h && !/\s$/.test(s.text) ? ' ' : '') + it.str; s.x2 = Math.max(s.x2, it.x + it.w); s.h = Math.max(s.h, it.h); s.items.push(it) }
    }
  }
  for (const s of out) s.text = s.text.normalize('NFC')
  return out
}

const Q = /^\s*(?:C(?:â|©|aâ|Â|AÂ)[uU]|Bài|BÀI|Question|QUESTION)\s*(\d{1,3})\s*(?:[.:)\]/]+|(?=\s|$|\())\s*/
const NUM = /^\s*(\d{1,3})\s*[.)]\s*(?!\d)/
const END = /^\s*(?:BẢNG\s+)?(?:ĐÁP ÁN|HƯỚNG DẪN (?:GIẢI|CHẤM)|LỜI GIẢI)(?![a-zà-ỹ])/
const STOP = /^[\s\-–—_.*=]*(?:(?:HẾT|Hết)[\s\-–—_.*=]*$|PHẦN\s+(?:[IVX]+|\d)(?![\wà-ỹ])|Phần\s+[IVX]+(?![\wà-ỹ])|(?:Thí sinh|Học sinh|Cán bộ coi thi|Giám thị).{0,30}không)|^\s*[\-–—_=]{5,}\s*$/
const RANGE = /(?:câu|questions?|from)\s*(?:hỏi\s*)?(?:từ\s*)?(\d{1,3})\s*(?:đến|tới|-|–|và|,|to|and|&)\s*(?:câu\s*)?(\d{1,3})/i
const LEAD = /^[\s*•\-(]*(?:dựa|sử dụng|dùng|đọc|cho|căn cứ|thông tin|dữ kiện|read|use|mark|based|choose)/i
const FOOT = /^\s*(?:trang\s*\d|.*(?:mã đề|page|trang)\s*:?\s*\d+(?:\s*\/\s*\d+)?\s*$|\d+\s*\/\s*\d+\s*$|[-–]?\s*\d{1,3}\s*[-–]?\s*$)/i

export const colOf = (p: PageInfo, x: number) => (p.cols === 2 && x >= p.mid - 1 ? 1 : 0)
export const before = (a: Pick<Mark, 'page' | 'col' | 'y'>, b: Pick<Mark, 'page' | 'col' | 'y'>) => a.page - b.page || a.col - b.col || a.y - b.y

/** Bỏ dòng đầu trang, chân trang (số trang, mã đề, dòng lặp lại ở các trang) */
function margins(pages: PageInfo[]) {
  const norm = (s: string) => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim(), seen = new Map<string, number>()
  const edge = (p: PageInfo, s: Seg) => (s.y < p.h * 0.075 ? 'top' : s.y - s.h > p.h * 0.915 ? 'bottom' : '')
  for (const p of pages) for (const k of new Set(p.segs.filter((s) => edge(p, s)).map((s) => edge(p, s) + norm(s.text)))) seen.set(k, (seen.get(k) ?? 0) + 1)
  for (const p of pages) for (const s of p.segs) {
    const e = edge(p, s)
    if (!e || Q.test(s.text) || !(FOOT.test(s.text) || (seen.get(e + norm(s.text)) ?? 0) >= Math.max(2, pages.length / 2))) continue
    if (e === 'top') p.top = Math.max(p.top, s.y + s.h * 0.35); else p.bottom = Math.min(p.bottom, s.y - s.h * 1.05)
  }
}

/** Đoạn chữ của một trang theo thứ tự đọc, bỏ đầu trang, chân trang */
const flow = (p: PageInfo) => p.segs.filter((s) => s.y > p.top && s.y - s.h * 0.5 < p.bottom).sort((a, b) => colOf(p, a.x) - colOf(p, b.x) || a.y - b.y || a.x - b.x)

export function analyse(raw: { w: number; h: number; items: Item[] }[]): { pages: PageInfo[]; marks: Mark[] } {
  const pages: PageInfo[] = raw.map((r) => ({ w: r.w, h: r.h, segs: segments(r.items), cols: 1, mid: r.w / 2, top: 0, bottom: r.h }))
  margins(pages)
  let re = Q
  const all = () => pages.flatMap((p, i) => p.segs.filter((s) => re.test(s.text)).map((s) => ({ p, i, s })))
  if (all().length < 2) re = NUM
  // Hai cột: có câu bắt đầu ở nửa phải và ở đó không có dòng chữ nào vắt ngang
  if (re === Q) {
    const right = all().filter(({ p, s }) => s.x > p.w * 0.45 && s.x < p.w * 0.7)
    if (right.length) for (const [i, p] of pages.entries()) {
      const own = right.filter((r) => r.i === i), mid = Math.min(...(own.length ? own : right).map((r) => r.s.x / r.p.w)) * p.w - 4
      const cross = p.segs.filter((s) => s.x < mid - 6 && s.x2 > mid + 6).length
      if (own.length || cross <= p.segs.length * 0.05) { p.cols = 2; p.mid = mid }
    }
  }
  // "Câu 7 trong sách" (không có dấu, tiếp theo là chữ thường) chỉ là nhắc tới, trừ khi cả đề đều viết như vậy
  const weak = (s: Seg, m: RegExpExecArray) => re === Q && !/[.:)\]/]\s*$/.test(m[0]) && /^\p{Ll}/u.test(s.text.slice(m[0].length))
  const heads = pages.flatMap((p) => flow(p)).flatMap((s) => { const m = re.exec(s.text); return m ? [{ s, no: +m[1], weak: weak(s, m) }] : [] })
  const cited = new Set(heads.filter((h) => h.weak).length < heads.length / 2 ? heads.filter((h) => h.weak).map((h) => h.s) : [])
  /** Số bị nhảy cóc mà các số ở giữa còn xuất hiện phía sau (trước khi quay về câu 1): không phải đầu câu */
  const early = (s: Seg, no: number, prev: number) => {
    for (const h of heads.slice(heads.findIndex((h) => h.s === s) + 1)) { if (cited.has(h.s)) continue; if (h.no === 1) return false; if (h.no > prev && h.no < no) return true }
    return false
  }
  const marks: Mark[] = []
  let prev = 0, id = 0, type: QType | undefined
  outer: for (const [page, p] of pages.entries()) {
    const f = flow(p), left = [0, 1].map((c) => Math.min(...f.filter((s) => colOf(p, s.x) === c).map((s) => s.x)))
    for (const [k, s] of f.entries()) {
      const col = colOf(p, s.x), put = (m: Partial<Mark>) => marks.push({ id: ++id, kind: 'q', page, col, y: Math.max(p.top, s.y - s.h * 1.02), h: s.h, ...m }), near = [s, ...f.slice(k + 1, k + 6)].map((x) => x.text).join(' ')
      if (END.test(s.text) && prev) { put({ kind: 'stop' }); break outer }
      if (STOP.test(s.text)) {
        if (/ph[ầẦ]n/i.test(s.text)) { prev = 0; const t = near.toLowerCase(); type = /đúng\s*(\/|,|-|hoặc)?\s*sai/.test(t) ? 'tf' : /trả lời ngắn/.test(t) ? 'short' : /nhiều (phương án|lựa chọn)|chọn một phương án|trắc nghiệm khách quan/.test(t) ? 'mcq' : undefined }
        put({ kind: 'stop' }); continue
      }
      const m = re.exec(s.text)
      if (m && !cited.has(s)) {
        const no = +m[1]
        // Số câu phải tăng dần, hoặc quay về 1 khi sang phần mới; loại các chỗ chỉ nhắc tới "Câu 3" giữa bài
        const ok = re === Q ? (no > prev && no <= prev + 10 && !(prev && no > prev + 1 && early(s, no, prev))) || (no === 1 && prev > 2) || (!prev && no <= 200) : (no === prev + 1 || (no === 1 && prev > 2)) && s.x < left[col] + 30
        if (ok) { prev = no; put({ no, type, label: { seg: s, len: m[0].length } }); continue }
      }
      const r = LEAD.test(s.text) && RANGE.exec([s.text, f[k + 1]?.text, f[k + 2]?.text].join(' '))
      if (r && +r[1] > prev && +r[2] > +r[1] && +r[2] - +r[1] < 15) put({ kind: 'lead', n: +r[2] - +r[1] + 1 })
    }
  }
  // Tiêu đề ở đầu tệp không cần đánh dấu
  while (marks[0]?.kind === 'stop') marks.shift()
  for (const [i, m] of marks.entries()) if (m.kind === 'q') m.type = guess(textOf(pages, m, marks[i + 1]), m.type)
  return { pages, marks }
}

/** Dạng câu: theo phương án có trong câu, rồi tới tiêu đề của phần */
export function guess(text: string, part?: QType): QType {
  const has = (abc: string, end: string) => [...abc].filter((c) => new RegExp(`(^|[\\s.;,)])${c}\\s*${end}`).test(text)).length >= abc.length - 1
  if (part === 'tf' || part === 'short') return part
  return has('ABCD', '[.):]') ? 'mcq' : has('abcd', '[).]') ? 'tf' : part ?? (text.trim() ? 'short' : 'mcq')
}

/** Các mảnh trang nằm giữa hai vết cắt */
export function slices(pages: PageInfo[], a: Mark, b?: Mark): Slice[] {
  const out: Slice[] = []
  for (let page = a.page; page < pages.length && (!b || page <= b.page); page++) {
    const p = pages[page]
    for (let col = 0; col < p.cols; col++) {
      const at = { page, col, y: 0 }
      if (before(at, { ...a, y: 0 }) < 0 || (b && before(at, { ...b, y: 0 }) > 0)) continue
      const y0 = page === a.page && col === a.col ? a.y : p.top, y1 = b && page === b.page && col === b.col ? b.y : p.bottom
      if (y1 - y0 > 3) out.push({ page, col, y0, y1 })
    }
  }
  return out
}
export const textOf = (pages: PageInfo[], a: Mark, b?: Mark) => slices(pages, a, b).flatMap((s) => {
  const p = pages[s.page]
  return flow(p).filter((g) => colOf(p, g.x) === s.col && g.y > s.y0 && g.y <= s.y1 + g.h * 0.2).map((g) => g.text)
}).join('\n')

export interface Cut { mark: Mark; type: QType; parts: Slice[][]; text: string }
/** Danh sách câu: mỗi câu gồm dữ kiện dùng chung (nếu có) rồi tới phần riêng của câu */
export function cuts(pages: PageInfo[], marks: Mark[]): Cut[] {
  const out: Cut[] = []
  let lead: { a: Mark; b?: Mark; left: number } | null = null
  for (const [i, m] of marks.entries()) {
    const next = marks[i + 1]
    if (m.kind === 'lead') lead = { a: m, b: next, left: m.n ?? 1 }
    if (m.kind !== 'q') continue
    const own = textOf(pages, m, next).replace(Q, ''), use = lead && lead.left-- > 0 ? lead : null
    out.push({ mark: m, type: m.type ?? 'mcq', parts: [...(use ? [slices(pages, use.a, use.b)] : []), slices(pages, m, next)], text: (use ? textOf(pages, use.a, use.b) + '\n' : '') + own })
  }
  return out
}
/** Chỗ số câu trong tệp bị nhảy: có thể một câu chưa nhận ra */
export function gaps(marks: Mark[]): string[] {
  const out: string[] = [], q = marks.filter((m) => m.kind === 'q' && m.no)
  q.forEach((m, i) => { const p = q[i - 1]?.no ?? 0; if (m.no !== p + 1 && m.no !== 1 && !(i === 0)) out.push(`sau câu ${p} là câu ${m.no} (trang ${m.page + 1})`) })
  return out
}

// ---- Nhập nhanh cả dãy đáp án. Trả về theo thứ tự câu trong phần; có ghi số câu thì xếp đúng câu đó
export function quick(type: QType, s: string): Map<number, any> {
  const out = new Map<number, any>()
  let i = 0
  if (type !== 'short') s = s.normalize('NFC').replace(/câu|phần|đáp án/gi, ' ')
  if (type === 'short') s.split(/[;\n\t]/).forEach((x, k) => { if (x.trim()) out.set(k, [x.trim()]) })
  else if (type === 'mcq') for (const m of s.toUpperCase().matchAll(/(?:(\d{1,3})\s*[-.:)]?\s*)?([A-D])/g)) { if (m[1]) i = +m[1] - 1; out.set(i++, 'ABCD'.indexOf(m[2])) }
  else for (const m of s.toUpperCase().matchAll(/(?:(\d{1,3})\s*[-.:)]?\s*)?((?:[ĐDSTF][\s,]*){4})/g)) { if (m[1]) i = +m[1] - 1; out.set(i++, [...m[2]].filter((c) => /[ĐDSTF]/.test(c)).map((c) => /[ĐDT]/.test(c))) }
  return out
}
