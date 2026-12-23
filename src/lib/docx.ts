// Đọc tệp Word (.docx) ngay trên trình duyệt thành văn bản để tách câu hỏi.
//  - Công thức Equation, MathType, Equation 3.0 -> LaTeX $...$; chỉ số trên/dưới cũng thành công thức
//  - Hình -> [Hình n], kèm dữ liệu ảnh
//  - Số thứ tự tự động của Word (Câu 1., A., a)) được viết ra
//  - Chữ cái phương án gạch chân, tô đỏ hoặc tô nền -> thêm dấu * (đáp án đúng)
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { mathTypeTex, uniTex } from './mathtype.ts'

export const UNREAD_MATH = '[công thức không đọc được]'
export const UNREAD_IMG = '[hình không đọc được]'
type Seg = { t: string; hot: boolean }

const kids = (e: Element) => Array.from(e.children)
const kid = (e: Element | null | undefined, n: string) => (e ? kids(e).find((c) => c.localName === n) : undefined)
const attr = (e: Element | null | undefined, n: string) => (e ? Array.from(e.attributes).find((a) => a.localName === n)?.value : undefined)
const val = (e: Element | null | undefined, n: string) => attr(kid(e, n), 'val')

// ------------------------------------------------ Công thức (OMML -> LaTeX)
const ACC: Record<string, string> = { '\u20d7': 'vec', '\u20d1': 'vec', '→': 'vec', '\u0302': 'widehat', '^': 'widehat', '\u0303': 'widetilde', '~': 'widetilde', '\u0305': 'overline', '\u0304': 'overline', '¯': 'overline', '\u0307': 'dot', '\u0308': 'ddot' }
const NARY: Record<string, string> = { '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '∑': '\\sum', '∏': '\\prod', '⋃': '\\bigcup', '⋂': '\\bigcap' }
const FN = /^(sin|cos|tan|cot|log|ln|lim|max|min|exp|sinh|cosh|tanh|arcsin|arccos|arctan|det|gcd|sup|inf|dim)$/
const DELIM: Record<string, string> = { '{': '\\{', '}': '\\}', '〈': '\\langle ', '⟨': '\\langle ', '〉': '\\rangle ', '⟩': '\\rangle ', '‖': '\\|', '': '.' }

const escTex = (s: string) => s.replace(/[\u{1d400}-\u{1d7ff}]/gu, (c) => c.normalize('NFKC')).replace(/\\/g, '\\backslash ').replace(/([{}%#&_])/g, '\\$1').replace(/\$/g, '')
  .replace(/−/g, '-').replace(/\u00a0/g, ' ').replace(/∖/g, '\\setminus ')
function mathText(t: string, plain: boolean) {
  const s = t.trim()
  if (FN.test(s)) return `\\${s} `
  // Chữ có dấu hoặc cụm từ thường phải đặt trong \text{} để không bị in nghiêng dính liền
  if (plain ? /[A-Za-zÀ-ỹ]{2,}/.test(t) : /[À-ÖØ-öø-ỹ]/.test(t)) return t.split(/([→←↔⇒⇔⇌⇄∈∉≤≥≠≈±×÷∞⊥∥∠Δ-ω]+)/).map((x, i) => (x && (i % 2 ? uniTex(x) : `\\text{${escTex(x)}}`))).join('')
  return uniTex(escTex(t))
}
const decimal = (s: string) => s.replace(/(\d),(?=\d)/g, '$1{,}') // 0,5 không bị giãn thành "0, 5"
export function tex(e: Element | undefined): string {
  if (!e) return ''
  const arg = (n: string) => tex(kid(e, n)), all = () => kids(e).map(tex).join('')
  switch (e.localName) {
    case 'r': {
      const pr = kid(e, 'rPr'), plain = !!kid(pr, 'nor') || val(pr, 'sty') === 'p'
      return kids(e).map((c) => (c.localName === 't' ? mathText(c.textContent ?? '', plain) : c.localName === 'sym' ? symbol(c) : '')).join('')
    }
    case 'f': {
      const type = val(kid(e, 'fPr'), 'type')
      return type === 'lin' ? `${arg('num')}/${arg('den')}` : type === 'noBar' ? `\\binom{${arg('num')}}{${arg('den')}}` : `\\dfrac{${arg('num')}}{${arg('den')}}`
    }
    case 'sSup': return `{${arg('e')}}^{${arg('sup')}}`
    case 'sSub': return `{${arg('e')}}_{${arg('sub')}}`
    case 'sSubSup': return `{${arg('e')}}_{${arg('sub')}}^{${arg('sup')}}`
    case 'sPre': return `{}_{${arg('sub')}}^{${arg('sup')}}{${arg('e')}}`
    case 'rad': { const d = arg('deg'); return d ? `\\sqrt[${d}]{${arg('e')}}` : `\\sqrt{${arg('e')}}` }
    case 'nary': {
      const pr = kid(e, 'naryPr'), c = val(pr, 'chr') ?? '∫', sub = arg('sub'), sup = arg('sup')
      return `${NARY[c] ?? escTex(c)}${val(pr, 'limLoc') === 'undOvr' ? '\\limits' : ''}${sub && `_{${sub}}`}${sup && `^{${sup}}`} ${arg('e')}`
    }
    case 'd': {
      const pr = kid(e, 'dPr'), q = (n: string, d: string) => { const v = kid(pr, n); const c = v ? attr(v, 'val') ?? '' : d; return DELIM[c] ?? c }
      const parts = kids(e).filter((c) => c.localName === 'e').map(tex)
      return `\\left${q('begChr', '(')}${parts.join(`\\,${val(pr, 'sepChr') ?? '|'}\\,`)}\\right${q('endChr', ')')}`
    }
    case 'func': return `${arg('fName')}{${arg('e')}}`
    case 'limLow': { const b = arg('e').trim(); return /^\\(lim|max|min|sup|inf)$/.test(b) ? `${b}\\limits_{${arg('lim')}}` : `\\underset{${arg('lim')}}{${b}}` }
    case 'limUpp': return `\\overset{${arg('lim')}}{${arg('e')}}`
    case 'acc': return `\\${ACC[val(kid(e, 'accPr'), 'chr') ?? '\u0302'] ?? 'widehat'}{${arg('e')}}`
    case 'bar': return `\\${val(kid(e, 'barPr'), 'pos') === 'top' ? 'overline' : 'underline'}{${arg('e')}}`
    case 'groupChr': { const c = val(kid(e, 'groupChrPr'), 'chr') ?? '⏟'; return c === '→' ? `\\overrightarrow{${arg('e')}}` : c === '⏞' ? `\\overbrace{${arg('e')}}` : c === '⏟' ? `\\underbrace{${arg('e')}}` : arg('e') }
    case 'borderBox': return `\\boxed{${arg('e')}}`
    case 'eqArr': return `\\begin{aligned}${kids(e).filter((c) => c.localName === 'e').map((x) => '&' + tex(x).replace(/\\&/g, '')).join('\\\\')}\\end{aligned}`
    case 'm': return `\\begin{matrix}${kids(e).filter((c) => c.localName === 'mr').map((r) => kids(r).map(tex).join('&')).join('\\\\')}\\end{matrix}`
    default: return /Pr$/.test(e.localName) ? '' : all()
  }
}

// Phông Symbol cũ: mã ký tự -> Unicode
const SYM: Record<string, string> = { '61': 'α', '62': 'β', '67': 'γ', '64': 'δ', '6C': 'λ', '6D': 'μ', '70': 'π', '72': 'ρ', '73': 'σ', '77': 'ω', '6A': 'φ', '71': 'θ', '44': 'Δ', '57': 'Ω', 'B0': '°', 'A3': '≤', 'B3': '≥', 'B9': '≠', 'A5': '∞', 'AE': '→', 'DE': '⇒', 'DB': '⇔', 'CE': '∈', 'CF': '∉', 'C8': '∪', 'C7': '∩', 'CC': '⊂', 'D0': '∠', '5E': '⊥', 'B1': '±', 'B4': '×', '22': '∀', '24': '∃', '2D': '−', 'BB': '≈' }
const symbol = (e: Element) => SYM[(attr(e, 'char') ?? '').slice(-2).toUpperCase()] ?? '□'

const roman = (n: number) => [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((s, [v, c]) => { while (n >= +v) { s += c; n -= +v } return s }, '')
const fmtNum = (n: number, f: string) => f === 'upperLetter' ? String.fromCharCode(64 + n) : f === 'lowerLetter' ? String.fromCharCode(96 + n) : f === 'upperRoman' ? roman(n) : f === 'lowerRoman' ? roman(n).toLowerCase() : String(n)

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' }

export async function readDocx(file: File): Promise<{ text: string; images: Blob[] }> {
  if (/\.doc$/i.test(file.name)) throw new Error('Đây là tệp Word đời cũ (.doc). Hãy mở bằng Word, chọn Save As, kiểu Word Document (.docx) rồi thử lại.')
  if (file.size > 30e6) throw new Error('Tệp lớn quá 30 MB. Hãy tách nhỏ đề rồi thử lại.')
  let zip: Record<string, Uint8Array>
  try { zip = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => /^word\/((document|numbering|styles)\.xml|_rels\/document\.xml\.rels|media\/|embeddings\/[^/]+\.bin$)/.test(f.name) }) } catch { throw new Error('Không mở được tệp. Hãy kiểm tra đây có phải tệp .docx không.') }
  const xml = (n: string) => (zip[n] ? new DOMParser().parseFromString(strFromU8(zip[n]), 'application/xml').documentElement : null)
  const doc = xml('word/document.xml')
  if (!doc) throw new Error('Tệp Word không có nội dung.')

  const rels = new Map(kids(xml('word/_rels/document.xml.rels') ?? doc).map((r) => [attr(r, 'Id'), attr(r, 'Target') ?? '']))
  const styles = new Map(kids(xml('word/styles.xml') ?? doc).filter((s) => s.localName === 'style').map((s) => [attr(s, 'styleId'), s]))
  const numRoot = xml('word/numbering.xml'), abs = new Map<string, Element>(), nums = new Map<string, { abs: string; own: boolean }>()
  for (const e of numRoot ? kids(numRoot) : []) {
    if (e.localName === 'abstractNum') abs.set(attr(e, 'abstractNumId')!, e)
    if (e.localName === 'num') nums.set(attr(e, 'numId')!, { abs: val(e, 'abstractNumId')!, own: kids(e).some((o) => o.localName === 'lvlOverride' && kid(o, 'startOverride')) })
  }
  const counters = new Map<string, number[]>()
  const images: Blob[] = []

  function numPr(pPr?: Element): Element | undefined {
    const own = kid(pPr, 'numPr')
    if (own) return own
    for (let id = val(pPr, 'pStyle'), i = 0; id && i < 10; i++) {
      const s = styles.get(id), n = kid(kid(s, 'pPr'), 'numPr')
      if (n) return n
      id = val(s, 'basedOn')
    }
  }
  function label(pPr?: Element) {
    const np = numPr(pPr), id = val(np, 'numId'), n = id ? nums.get(id) : undefined, a = n && abs.get(n.abs)
    if (!a) return ''
    const lv = Number(val(np, 'ilvl') ?? 0), key = n.own ? 'n' + id : 'a' + n.abs, c = counters.get(key) ?? []
    const level = (i: number) => kids(a).find((l) => l.localName === 'lvl' && attr(l, 'ilvl') === String(i))
    const start = (i: number) => Number(val(level(i), 'start') ?? 1)
    c[lv] = c[lv] == null ? start(lv) : c[lv] + 1
    c.length = lv + 1
    counters.set(key, c)
    if (val(level(lv), 'numFmt') === 'bullet') return ''
    return (val(level(lv), 'lvlText') ?? '').replace(/%(\d)/g, (_, d) => fmtNum(c[d - 1] ?? start(d - 1), val(level(d - 1), 'numFmt') ?? 'decimal'))
  }

  const part = (id?: string) => { const t = id ? rels.get(id) : undefined; return t ? zip['word/' + t.replace(/^\/?(word\/)?/, '')] : undefined }
  const math = (t: string) => { const m = decimal(t.replace(/\s*\n\s*/g, ' ').trim()); return m && `$${m}$` }
  function picture(id?: string): string {
    const target = id ? rels.get(id) : undefined, ext = target?.split('.').pop()?.toLowerCase() ?? ''
    const data = part(id)
    if (data && /^(wmf|emf)$/.test(ext)) { const t = mathTypeTex(data); return t == null ? UNREAD_IMG : math(t) }
    if (!data || !MIME[ext]) return UNREAD_IMG
    images.push(new Blob([data as BlobPart], { type: MIME[ext] }))
    return `[Hình ${images.length}]`
  }
  const isHot = (rPr?: Element) => {
    const u = val(rPr, 'u'), h = val(rPr, 'highlight'), c = val(rPr, 'color') ?? ''
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16))
    return !!(u && u !== 'none') || !!(h && h !== 'none' && h !== 'white') || (/^[0-9a-f]{6}$/i.test(c) && r >= 0xb0 && g <= 0x60 && b <= 0x60)
  }

  function inline(e: Element, out: Seg[]) {
    for (const c of kids(e)) switch (c.localName) {
      case 'r': {
        const pr = kid(c, 'rPr'), hot = isHot(pr), va = val(pr, 'vertAlign')
        const run: Seg[] = []
        for (const x of kids(c)) switch (x.localName) {
          case 't': {
            const t = (x.textContent ?? '').replace(/\$/g, '＄')
            run.push({ hot, t: va && va !== 'baseline' && t.trim() ? `$${va === 'superscript' ? '^' : '_'}{${mathText(t.trim(), true)}}$` : t }); break
          }
          case 'tab': run.push({ t: '\t', hot: false }); break
          case 'br': case 'cr': run.push({ t: '\n', hot: false }); break
          case 'instrText': if (/^\s*EQ\s/i.test(x.textContent ?? '')) run.push({ t: UNREAD_MATH, hot: false }); break // công thức gõ bằng mã trường EQ
          case 'noBreakHyphen': run.push({ t: '-', hot }); break
          case 'sym': run.push({ t: symbol(x), hot }); break
          case 'drawing': case 'pict': case 'object': case 'AlternateContent': run.push(...graphic(x)); break
        }
        out.push(...run); break
      }
      case 'oMath': out.push({ t: math(tex(c)), hot: false }); break
      case 'del': case 'moveFrom': case 'pPr': break
      default: inline(c, out)
    }
  }
  function graphic(x: Element): Seg[] {
    if (x.localName === 'AlternateContent') {
      const from = (n: string) => kids(kid(x, n) ?? x.ownerDocument.createElement('x')).flatMap(graphic)
      const a = from('Choice')
      return a.some((s) => s.t !== UNREAD_IMG) ? a : from('Fallback').length ? from('Fallback') : a
    }
    const find = (n: string) => Array.from(x.getElementsByTagNameNS('*', n))
    const ole = find('OLEObject')[0]
    if (ole) { // MathType hoặc Equation 3.0; nếu đối tượng hỏng thì thử lấy công thức cất trong ảnh xem trước
      const data = part(attr(ole, 'id')), t = data && mathTypeTex(data)
      if (t != null) return [{ t: math(t), hot: false }]
      const p = picture(attr(find('imagedata')[0], 'id'))
      return [{ t: p === UNREAD_IMG && /^(Equation|MathType)/i.test(attr(ole, 'ProgID') ?? '') ? UNREAD_MATH : p, hot: false }]
    }
    const ids = [...find('blip').map((b) => attr(b, 'embed')), ...find('imagedata').map((b) => attr(b, 'id'))]
    return (ids.length ? ids.map((i) => picture(i)) : [UNREAD_IMG]).map((t) => ({ t, hot: false }))
  }

  function paragraph(p: Element): string {
    const pPr = kid(p, 'pPr'), segs: Seg[] = []
    inline(p, segs)
    const num = label(pPr)
    if (num) segs.unshift({ t: num + ' ', hot: isHot(kid(pPr, 'rPr')) || !!segs.find((s) => s.t.trim())?.hot })
    const text = segs.map((s) => s.t).join(''), hot = segs.flatMap((s) => Array<boolean>(s.t.length).fill(s.hot))
    let out = '', last = 0
    for (const m of text.matchAll(/(^|\s)([A-F](?=\s*[.)])|[a-d](?=\s*\)))/g)) {
      const at = m.index + m[1].length
      if (hot[at]) { out += text.slice(last, at) + '*'; last = at }
    }
    return (out + text.slice(last)).replace(/\$\$/g, '$ $')
  }
  function block(e: Element): string[] {
    return kids(e).flatMap((c) => {
      if (c.localName === 'p') return [paragraph(c)]
      if (c.localName === 'tbl') return kids(c).filter((r) => r.localName === 'tr').map((r) => {
        const cells = kids(r).filter((x) => x.localName === 'tc').map((x) => block(x).join('\n').trim())
        // Bảng dùng để xếp phương án thì nối bằng khoảng trắng; bảng số liệu thì giữ vạch ngăn
        return cells.reduce((s, x, i) => s + (i ? (!x || /^\*?[A-Fa-d]\s*[.)]/.test(x) ? '\t' : ' | ') : '') + x, '')
      })
      return c.localName === 'sdt' || c.localName === 'sdtContent' || c.localName === 'ins' ? block(c) : []
    })
  }
  return { text: block(kid(doc, 'body') ?? doc).join('\n').replace(/\n{3,}/g, '\n\n').trim(), images }
}

/** Tạo tệp Word đơn giản (dùng cho tệp mẫu) */
export function writeDocx(lines: string[]): Blob {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', pk = 'http://schemas.openxmlformats.org'
  const body = lines.map((l) => `<w:p><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${/^(Câu \d+\.|Chủ đề)/.test(l) ? '<w:b/>' : ''}<w:sz w:val="26"/></w:rPr><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join('')
  const z = zipSync({
    '[Content_Types].xml': strToU8(`${head}<Types xmlns="${pk}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    '_rels/.rels': strToU8(`${head}<Relationships xmlns="${pk}/package/2006/relationships"><Relationship Id="rId1" Type="${pk}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`${head}<w:document xmlns:w="${pk}/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`),
  })
  return new Blob([z as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}
