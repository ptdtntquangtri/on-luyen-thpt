// Tách câu hỏi từ văn bản (dán hoặc đọc từ Word) và từ bảng Excel
import type { Catalog, QType, Question } from './api'
import { ABC, TYPES } from './util'
import { UNREAD_IMG, UNREAD_MATH } from './docx'

export type Parsed = Pick<Question, 'type' | 'content' | 'options' | 'answer' | 'explanation'> & {
  no: string; topic: string; lesson: string; level: number | null; imgs: number[]; error?: string
}
export const sameName = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()

/** So tên bài, bỏ qua số thứ tự: “Bài 2. Cực trị” = “Cực trị” */
export const lessonKey = (s: string) => { const k = sameName(s); return k.replace(/^bài( học)?\s*\d+\s*[.:)–-]?\s*/, '') || k }
const levelOf = (s: string): number | null => {
  const t = sameName(s)
  return /^(1|nb|b|nhận biết|biết)$/.test(t) ? 1 : /^(2|th|h|thông hiểu|hiểu)$/.test(t) ? 2 : /^(3|4|vd|vdc|vận dụng|vận dụng cao)$/.test(t) ? 3 : null
}
/** "Đ S Đ S", "ĐSĐS", "Đúng, Sai, Đúng, Sai", "a) Đ b) S c) Đ d) S" -> [true, false, true, false] */
export function parseTF(key: string): boolean[] {
  const bare = /a\s*[).:-]/i.test(key) ? key.replace(/(^|[^\p{L}])[a-d]\s*[).:-]/giu, '$1 ') : key
  return [...bare.toUpperCase().replace(/ĐÚNG|TRUE/g, 'Đ').replace(/SAI|FALSE/g, 'S').replace(/[^ĐDTSF]/g, '')].map((m) => 'ĐDT'.includes(m))
}
// Đáp án gõ bằng công thức: "$0{,}5$" -> "0,5"
const bare = (s: string) => { const m = s.match(/^\$([^$]*)\$$/)?.[1].replace(/\{,\}/g, ',').replace(/\\text\{([^{}]*)\}|[~\s]/g, '$1'); return m && /^[-+]?[\d.,/]+$/.test(m) ? m : s }
const splitShort = (s: string) => s.split(/\s*[|;]\s*/).map((x) => bare(x.trim())).filter(Boolean)

function check(q: Parsed): Parsed {
  const all = [q.content, ...q.options, q.explanation].join('\n')
  const e = q.error ?? (!q.content ? 'Thiếu nội dung câu hỏi'
    : q.options.some((o) => !o) ? 'Có phương án để trống'
    : all.includes(UNREAD_MATH) ? 'Có công thức không đọc được, hãy gõ lại bằng $...$ hoặc bằng Equation'
    : all.includes(UNREAD_IMG) ? 'Có hình vẽ không đọc được, hãy xóa chỗ đánh dấu và thêm hình sau'
    : undefined)
  return { ...q, error: e }
}

/**
 *   Chủ đề: Hàm số            (áp dụng cho các câu phía sau, đến khi gặp chủ đề khác)
 *   Câu 1. [TH] ...  A. ... B. ... C. ... D. ...   Đáp án: B      Lời giải: ...
 *   Câu 2. ...       a) ... b) ... c) ... d) ...   Đáp án: Đ S Đ S
 *   Câu 3. ...                                     Đáp án: 12,5
 * Dấu * trước phương án (*B. ...) cũng là đáp án đúng.
 */
export function parseQuestions(text: string): Parsed[] {
  const blocks: { no: string; topic: string; lesson: string; level: number | null; body: string[] }[] = []
  let topic = '', lesson = '', cur: (typeof blocks)[number] | null = null
  const lines = text.normalize('NFC').replace(/\r/g, '').replace(/\u00a0/g, ' ').split('\n')
  // “Bài 2. Cực trị” là tên bài khi đứng ngay trước một câu hoặc một phần; ở chỗ khác có thể là nội dung câu hỏi
  const heading = (i: number) => { const m = lines[i].match(/^\s*(Bài\s+\d+\s*[.:]\s*\S.{0,140})$/i); return m && /^\s*(Câu\s+\d+\s*[.:)[(]|PHẦN\s+([IVX]+|\d+)\b)/i.test(lines.slice(i + 1).find((x) => x.trim()) ?? '') ? m : null }
  for (const [i, line] of lines.entries()) {
    const q = line.match(/^\s*Câu\s+(\d+)\s*(?:[.:)]|(?=[[(]))\s*(.*)$/i), t = line.match(/^\s*Chủ đề(?:\s+\d+)?\s*[:.]\s*(.+)$/i), l = line.match(/^\s*Bài học(?:\s+\d+)?\s*[:.]\s*(.+)$/i) ?? heading(i)
    if (q) {
      const lv = q[2].match(/^[[(]\s*([^\])]{1,20})\s*[\])]\s*[.:]?\s*/), level = lv ? levelOf(lv[1]) : null
      blocks.push((cur = { no: q[1], topic, lesson, level, body: [level ? q[2].slice(lv![0].length) : q[2]] }))
    } else if (t) { topic = t[1].trim(); lesson = ''; cur = null } else if (l) { lesson = l[1].trim(); cur = null }
    // Tiêu đề phần, dòng "Hết", bảng đáp án cuối đề không thuộc câu nào
    else if (/^\s*(PHẦN\s+([IVX]+|\d+)\b|[-–—.*\s]*HẾT[-–—.*\s]*$|BẢNG ĐÁP ÁN)/i.test(line)) cur = null
    else cur?.body.push(line)
  }
  return blocks.map(parseBlock).map(check)
}

function parseBlock({ no, topic, lesson, level, body }: { no: string; topic: string; lesson: string; level: number | null; body: string[] }): Parsed {
  let b = '\n' + body.join('\n'), explanation = '', key = ''
  const imgs = [...b.matchAll(/\[Hình (\d+)\]/g)].map((m) => +m[1])
  b = b.replace(/[ \t]*\[Hình \d+\][ \t]*/g, ' ')
  const lv = b.match(/\n\s*Mức độ\s*[:.]\s*(.+)/i)
  if (lv) { level = levelOf(lv[1]) ?? level; b = b.replace(lv[0], '') }
  const ex = b.match(/\n\s*(?:Lời giải|Hướng dẫn(?: giải)?|Giải thích)\s*[:.]?\s*([\s\S]*)$/i)
  if (ex) { explanation = ex[1].trim(); b = b.slice(0, ex.index) }
  const ka = b.match(/\n\s*(?:Đáp án|Đáp số)(?:\s+đúng)?\s*[:.]?\s*(.+)/i) ?? explanation.match(/^\s*(?:Đáp án)\s*[:.]\s*(.+)/i)
  if (ka) { key = ka[1].trim(); b = b.replace(ka[0], ''); explanation = explanation.replace(ka[0], '').trim() }
  const base = { no, topic, lesson, level, imgs, explanation }

  const flat = b.replace(/\$[^$\n]*\$/g, (m) => '$'.repeat(m.length))
  // Tìm lần lượt các nhãn theo đúng thứ tự, ở đầu dòng hoặc sau khoảng trắng
  const pick = (labels: string[], close: string) => {
    const pos: { at: number; end: number; star: boolean }[] = []
    let from = 0
    for (const l of labels) {
      const re = new RegExp(`(^|\\s)(\\*?)${l}\\s*${close}\\s*`, 'g'); re.lastIndex = from
      const r = re.exec(flat)
      if (!r) break
      pos.push({ at: r.index, end: re.lastIndex, star: r[2] === '*' })
      from = Math.max(re.lastIndex - 1, r.index + 1) // lùi 1 để phương án trống vẫn thấy nhãn kế tiếp
    }
    return pos
  }
  const cut = (p: ReturnType<typeof pick>) => p.map((x, i) => b.slice(x.end, Math.max(x.end, p[i + 1]?.at ?? b.length)).trim())

  const tf = pick(['a', 'b', 'c', 'd'], '\\)')
  if (tf.length === 4) {
    const answer = key ? parseTF(key) : tf.some((x) => x.star) ? tf.map((x) => x.star) : []
    return { ...base, type: 'tf', content: b.slice(0, tf[0].at).trim(), options: cut(tf), answer, error: answer.length === 4 ? undefined : 'Cần đáp án cho đủ 4 ý, ví dụ: Đ S Đ S' }
  }
  const mc = pick([...ABC], '[.)]')
  if (mc.length >= 2) {
    const stars = mc.flatMap((x, i) => (x.star ? [i] : [])), said = (key.replace(/^\$(?:\\(?:text|mathrm|mathbf)\{)?([A-F])\}?\$/, '$1') || explanation.match(/Chọn\s+(?:đáp án\s+|phương án\s+)?([A-F])\b/)?.[1] || '').match(/^\s*([A-Fa-f])(?![\p{L}])/u)
    const answer = said ? ABC.indexOf(said[1].toUpperCase()) : stars.length === 1 ? stars[0] : -1
    return { ...base, type: 'mcq', content: b.slice(0, mc[0].at).trim(), options: cut(mc), answer,
      error: answer >= 0 && answer < mc.length ? undefined : stars.length > 1 && stars.length < mc.length ? 'Có nhiều phương án được đánh dấu đúng' : 'Chưa có đáp án đúng' }
  }
  return { ...base, type: 'short', content: b.trim(), options: [], answer: splitShort(key), error: key ? undefined : 'Chưa có đáp án' }
}

export const EXCEL_HEAD = ['Dạng câu', 'Nội dung câu hỏi', 'A', 'B', 'C', 'D', 'Đáp án', 'Chủ đề', 'Bài học', 'Mức độ', 'Lời giải']
export const EXCEL_SAMPLE = [
  ['Nhiều phương án', 'Nghiệm của phương trình $2x - 6 = 0$ là', '$x = 2$', '$x = 3$', '$x = 6$', '$x = -3$', 'B', 'Phương trình', 'Phương trình bậc nhất', 'Biết', '$2x = 6$ nên $x = 3$.'],
  ['Đúng/Sai', 'Cho hàm số $y = x^2$. Xét tính đúng sai:', 'Đồ thị là một parabol.', 'Hàm số đồng biến trên $\\mathbb{R}$.', 'Giá trị nhỏ nhất bằng $0$.', 'Đồ thị đi qua điểm $(1; 2)$.', 'Đ S Đ S', 'Hàm số', 'Hàm số bậc hai', 'Hiểu', ''],
  ['Trả lời ngắn', 'Tính $\\dfrac{5}{2}$ dưới dạng số thập phân.', '', '', '', '', '2,5', 'Phương trình', '', 'Biết', ''],
]

/** Bảng Excel -> câu hỏi. Ô ngày tháng được giữ nguyên kiểu Date để phát hiện trường hợp Excel tự đổi "1/2" thành ngày. */
export function parseSheet(rows: unknown[][]): Parsed[] {
  const str = (c: unknown) => (c == null ? '' : c === true ? 'Đ' : c === false ? 'S' : String(c)).normalize('NFC').trim(), norm = (c: unknown) => sameName(str(c))
  const h = rows.findIndex((r) => r.some((c) => /^(nội dung|câu hỏi)/.test(norm(c))) && r.some((c) => /^đáp án/.test(norm(c))))
  if (h < 0) throw new Error('Không thấy dòng tiêu đề có cột “Nội dung câu hỏi” và “Đáp án”. Hãy dùng tệp mẫu.')
  const col = (re: RegExp) => rows[h].findIndex((c) => re.test(norm(c)))
  const cType = col(/^dạng/), cText = col(/^(nội dung|câu hỏi)/), cKey = col(/^đáp án/), cTopic = col(/^chủ đề/), cLesson = col(/^bài( học)?$/), cLevel = col(/^mức/), cEx = col(/^(lời giải|giải thích|hướng dẫn)/)
  const cOpt = [...ABC].map((l) => col(new RegExp(`^(phương án |ý )?${l.toLowerCase()}$`))).filter((i) => i >= 0)
  return rows.slice(h + 1).map((r, i): Parsed | null => {
    const at = (c: number) => (c < 0 ? '' : str(r[c])), content = at(cText), key = at(cKey)
    let options = cOpt.map((c) => at(c))
    while (options.length && !options.at(-1)) options.pop()
    if (!content && !key && !options.length) return null
    const kind = norm(at(cType)), marks = parseTF(key)
    const type: QType | null = /đúng|đ\/s|sai/.test(kind) ? 'tf' : /ngắn/.test(kind) ? 'short' : /phương án|trắc nghiệm|abcd|nhiều/.test(kind) ? 'mcq'
      : kind ? null : !options.length ? 'short' : options.length === 4 && marks.length === 4 && !/^[a-f]$/i.test(key) ? 'tf' : 'mcq'
    const q = { no: String(h + i + 2), topic: at(cTopic), lesson: at(cLesson), level: levelOf(at(cLevel)), imgs: [], content, explanation: at(cEx), type: type ?? 'mcq', options: type === 'short' ? [] : options }
    if (!type) return { ...q, answer: null, error: `Dạng câu “${at(cType)}” chưa đúng. Hãy ghi một trong: ${Object.values(TYPES).map((t) => t.name).join('; ')}` }
    const isDate = [...cOpt, cKey, cText].some((c) => r[c] instanceof Date)
    if (isDate) return { ...q, answer: null, error: 'Excel đã tự đổi một ô thành ngày tháng (ví dụ 1/2). Hãy định dạng ô đó là Text rồi gõ lại' }
    if (type === 'tf') return check({ ...q, answer: marks, error: options.length !== 4 ? 'Câu đúng/sai cần đủ 4 ý ở cột A, B, C, D' : marks.length !== 4 ? 'Cần đáp án cho đủ 4 ý, ví dụ: Đ S Đ S' : undefined })
    if (type === 'short') return check({ ...q, answer: splitShort(key), error: key ? undefined : 'Chưa có đáp án' })
    const answer = /^[A-F]$/i.test(key) ? ABC.indexOf(key.toUpperCase()) : -1
    return check({ ...q, answer, error: options.length < 2 ? 'Cần ít nhất 2 phương án' : answer < 0 || answer >= options.length ? 'Cột Đáp án phải là chữ cái của phương án đúng' : undefined })
  }).filter((q): q is Parsed => !!q)
}

export interface TopicRow { no: number; name: string; lesson: string; subject_id: number; grade: number; error?: string; exists?: boolean }
export const TOPIC_HEAD = ['Môn', 'Khối', 'Chủ đề', 'Bài học']
/** Đọc danh sách chủ đề, bài học. Ô Môn, Khối (và Chủ đề, nếu dòng có tên bài) để trống (hoặc gộp ô) thì theo dòng trên; chưa có dòng trên thì theo môn, khối đang chọn. */
export function parseTopics(rows: unknown[][], cat: Pick<Catalog, 'subjects' | 'topics' | 'lessons'>, now: { subject_id: number; grade: number }): TopicRow[] {
  const str = (c: unknown) => (c == null ? '' : String(c)).normalize('NFC').replace(/\s+/g, ' ').trim(), norm = (c: unknown) => sameName(str(c))
  const isName = (c: unknown) => /^(chủ đề|chuyên đề|tên (chủ đề|chuyên đề).*)$/.test(norm(c)), subj = (s: string) => sameName(s).replace(/^môn /, '').replace(/lý/g, 'lí').replace(/hoá/g, 'hóa')
  // “Vật lý” = “Vật lí”; “Hóa” = “Hóa học”, miễn là chỉ khớp đúng một môn
  const subjectId = (s: string) => { const k = subj(s), near = cat.subjects.filter((x) => subj(x.name).startsWith(k + ' ') || k.startsWith(subj(x.name) + ' ')); return (cat.subjects.find((x) => subj(x.name) === k) ?? (near.length === 1 ? near[0] : undefined))?.id }
  const h = rows.findIndex((r) => r.some(isName)), col = (re: RegExp) => (h < 0 ? -1 : rows[h].findIndex((c) => re.test(norm(c))))
  if (h < 0 && rows.some((r) => r.filter((c) => str(c)).length > 1)) throw new Error('Không thấy dòng tiêu đề có cột “Chủ đề”. Hãy dùng tệp mẫu.')
  const cName = h < 0 ? -1 : rows[h].findIndex(isName), cSubj = col(/^(tên )?môn/), cGrade = col(/^(khối|lớp)/), cLesson = col(/^(tên )?bài( học)?$/)
  const seen = new Set(cat.topics.map((t) => `${t.subject_id}|${t.grade}|${sameName(t.name)}`)), out: TopicRow[] = []
  for (const l of cat.lessons) { const t = cat.topics.find((x) => x.id === l.topic_id); if (t) seen.add(`${t.subject_id}|${t.grade}|${sameName(t.name)}|${sameName(l.name)}`) }
  let sText = '', gText = '', above: unknown
  rows.slice(h + 1).forEach((r, i) => {
    sText = (cSubj < 0 ? '' : str(r[cSubj])) || sText; gText = (cGrade < 0 ? '' : str(r[cGrade])) || gText
    const rawLesson = cLesson < 0 ? '' : r[cLesson], lesson = str(rawLesson)
    const raw = h < 0 ? r.find((c) => str(c)) : str(r[cName]) ? r[cName] : lesson ? above : '', name = raw instanceof Date ? raw.toLocaleDateString('vi-VN', { timeZone: 'UTC' }) : str(raw)
    if (!name) return
    above = raw
    const s = sText ? subjectId(sText) : now.subject_id
    const g = gText ? Number(/^(?:khối|lớp)?\s*(10|11|12)$/i.exec(gText)?.[1]) : now.grade
    const row: TopicRow = { no: h + i + 2, name, lesson, subject_id: s ?? 0, grade: g || 0 }, kt = `${s}|${g}|${sameName(name)}`, k = lesson ? `${kt}|${sameName(lesson)}` : kt
    if (raw instanceof Date || rawLesson instanceof Date) row.error = 'Excel đã tự đổi ô này thành ngày tháng. Hãy định dạng ô là Text rồi gõ lại'
    else if (!s) row.error = `Không có môn “${sText}” trong hệ thống`
    else if (!g) row.error = `Khối “${gText}” chưa đúng, chỉ ghi 10, 11 hoặc 12`
    else if (name.length > 150 || lesson.length > 150) row.error = `Tên ${name.length > 150 ? 'chủ đề' : 'bài học'} dài quá 150 ký tự`
    else if (seen.has(k)) row.exists = true
    else seen.add(k).add(kt)
    out.push(row)
  })
  return out
}
