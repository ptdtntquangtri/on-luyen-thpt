// Đọc công thức MathType và Microsoft Equation 3.0 nhúng trong Word -> LaTeX.
// Công thức nằm ở dòng dữ liệu "Equation Native" của đối tượng OLE, hoặc trong phần chú thích của ảnh WMF/EMF,
// theo định dạng nhị phân MTEF (bản 3 của Equation 3.0, bản 5 của MathType 5 trở lên).
// Gặp dữ liệu lạ thì trả về null để người dùng được báo, không đoán.

// --------------------------------------------------------- Tệp OLE
export function oleStream(d: Uint8Array, name: string): Uint8Array | null {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength), END = 0xfffffffa
  if (d.length < 512 || v.getUint32(0) !== 0xd0cf11e0) return null
  const size = 1 << v.getUint16(30, true), mini = 1 << v.getUint16(32, true), cutoff = v.getUint32(56, true), per = size / 4
  const at = (s: number) => (s + 1) * size, u32 = (o: number) => v.getUint32(o, true)
  const fatAt: number[] = []
  for (let i = 0; i < 109; i++) { const s = u32(76 + i * 4); if (s < END) fatAt.push(s) }
  for (let s = u32(68), n = 0; s < END && n < 1000; n++) {
    for (let i = 0; i < per - 1; i++) { const x = u32(at(s) + i * 4); if (x < END) fatAt.push(x) }
    s = u32(at(s) + (per - 1) * 4)
  }
  const next = (s: number) => u32(at(fatAt[Math.floor(s / per)]) + (s % per) * 4)
  const read = (first: number, len: number, step: number, pos: (s: number) => number, nx: (s: number) => number, src: Uint8Array) => {
    const out = new Uint8Array(len)
    for (let s = first, o = 0; o < len; o += step, s = nx(s)) {
      if (s >= END) throw new Error('OLE')
      out.set(src.subarray(pos(s), pos(s) + Math.min(step, len - o)), o)
    }
    return out
  }
  const chain = (first: number) => { let n = 0; for (let s = first; s < END && n <= d.length / size; s = next(s)) n++; return read(first, n * size, size, at, next, d) }
  const dir = chain(u32(48)), dv = new DataView(dir.buffer)
  const entry = (o: number) => ({ name: new TextDecoder('utf-16le').decode(dir.subarray(o, o + Math.max(0, dv.getUint16(o + 64, true) - 2))), start: dv.getUint32(o + 116, true), len: dv.getUint32(o + 120, true) })
  for (let o = 128; o + 128 <= dir.length; o += 128) {
    const e = entry(o)
    if (e.name !== name || !e.len || e.len > d.length) continue
    if (e.len >= cutoff) return read(e.start, e.len, size, at, next, d)
    const root = entry(0), box = read(root.start, root.len, size, at, next, d), mf = chain(u32(60)), mv = new DataView(mf.buffer)
    return read(e.start, e.len, mini, (s) => s * mini, (s) => mv.getUint32(s * 4, true), box)
  }
  return null
}

const ascii = (d: Uint8Array, at: number, s: string) => { for (let i = 0; i < s.length; i++) if (d[at + i] !== s.charCodeAt(i)) return false; return true }
/** Công thức cất trong ảnh xem trước WMF/EMF (khi đối tượng gốc bị mất, công thức bị dán thành ảnh) */
function mtefInImage(d: Uint8Array): Uint8Array | null {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength), parts: Uint8Array[] = []
  let got = 0
  for (let i = 0; i + 20 < d.length; i++) {
    if (d[i] !== 0x41 || !ascii(d, i, 'AppsMFCC')) continue
    const total = v.getUint32(i + 10, true), len = v.getUint32(i + 14, true)
    let s = i + 18
    while (s < d.length && d[s]) s++
    if (!len || s + 1 + len > d.length) return null
    parts.push(d.subarray(s + 1, s + 1 + len)); got += len
    if (got >= total) { const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length } return all }
    i = s + len
  }
  for (let i = 0; i + 12 < d.length; i++) if (d[i] === 0x4d && ascii(d, i, 'MathTypeUU')) return d.subarray(i + 12, i + 12 + v.getUint16(i + 10))
  return null
}

// --------------------------------------------------------- MTEF -> cây
type Char = { k: 'char'; face: number; code: number; emb: number[]; font: string; italic: boolean; shift: number }
type Line = { k: 'line'; items: Node[]; none: boolean }
type Tmpl = { k: 'tmpl'; sel: number; v: number; kids: Node[] }
type Pile = { k: 'pile'; align: number; kids: Node[] }
type Matrix = { k: 'matrix'; align: number; rows: number; cols: number; rowLine: number[]; colLine: number[]; kids: Node[] }
type Node = Char | Line | Tmpl | Pile | Matrix

// Mã khuôn mẫu của bản 5; bản 3 được quy về các mã này
const T = { INTERVAL: 9, ROOT: 10, FRACT: 11, UBAR: 12, OBAR: 13, ARROW: 14, INTEG: 15, SUM: 16, INTOP: 21, SUMOP: 22, LIM: 23, HBRACE: 24, HBRACK: 25, LDIV: 26, SUB: 27, SUP: 28, SUBSUP: 29, DIRAC: 30, VEC: 31, TILDE: 32, HAT: 33, ARC: 34, STRIKE: 36, BOX: 37 }
function fromV3(sel: number, v: number): [number, number] {
  if (sel <= 7) return [sel, v === 1 ? 1 : v === 2 ? 2 : 3]
  if (sel <= 12) return [T.INTERVAL, [0x22, 0x33, 0x23, 0x12, 0x30][sel - 8]]
  if (sel === 13) return [T.ROOT, v]
  if (sel === 14) return [T.FRACT, v]
  if (sel === 15 || sel === 44) return [[T.SUP, T.SUB, T.SUBSUP][v] ?? T.SUBSUP, sel === 44 ? 1 : 0]
  if (sel <= 17) return [sel === 16 ? T.UBAR : T.OBAR, v]
  if (sel <= 20) return [T.ARROW, [0x10, 0x20, 0x30][sel - 18]]
  if (sel <= 26) return [T.INTEG, ((sel - 21) % 3) + 1 + (sel >= 24 ? 0x40 : v >= 3 ? 4 : 0)]
  if (sel <= 28) return [T.HBRACE, sel === 27 ? 1 : 0]
  if (sel <= 38) return [T.SUM + ((sel - 29) >> 1), sel % 2 ? 0x40 : 0]
  if (sel === 39) return [T.LIM, 0]
  if (sel === 40) return [T.LDIV, 1]
  if (sel === 41) return [T.FRACT, 2]
  if (sel === 42) return [T.INTOP, 0]
  if (sel === 43) return [T.SUMOP, 0x40]
  if (sel === 45) return [T.DIRAC, v === 1 ? 1 : v === 2 ? 2 : 3]
  if (sel === 46 || sel === 47) return [T.VEC, [1, 2, 3][v] + (sel === 46 ? 4 : 0)]
  if (sel === 48) return [T.BOX, 0x1e]
  throw new Error('khuôn mẫu lạ')
}

function parse(d: Uint8Array): Node[] {
  let p = 0, depth = 0
  const u8 = () => { if (p >= d.length) throw new Error('hết dữ liệu'); return d[p++] }
  const u16 = () => u8() | (u8() << 8), uint = () => { const a = u8(); return a < 255 ? a : u16() }
  const str = () => { const s = p; while (u8()); return String.fromCharCode(...d.subarray(s, p - 1)) }
  const ver = u8()
  if (ver < 3 || ver > 5) throw new Error('bản MTEF lạ')
  p += 4
  const five = ver === 5
  if (five) { str(); u8() }
  const fonts: string[] = [], styles: { font: string; italic: boolean }[] = [], prefs: { font: string; italic: boolean }[] = [], old = new Map<number, { font: string; italic: boolean }>()
  let script = false // đang ở cỡ chữ chỉ số
  // Độ xê dịch bằng tay; trả về độ lệch dọc (âm là lên trên)
  const nudge = () => { const x = u8(), y = u8(); if (x !== 0x80 || y !== 0x80) return y - 128; u16(); return (u16() << 16) >> 16 }
  const ruler = () => { if (d[p] === 7) p++; for (let n = u8(); n > 0; n--) { u8(); u16() } }
  const dims = () => { // mảng kích thước ghi theo từng nửa byte, mỗi số kết thúc bằng 0xF
    let half = -1
    const nib = () => { if (half >= 0) { const x = half; half = -1; return x } const b = u8(); half = b & 15; return b >> 4 }
    for (let n = u8(); n > 0; n--) { nib(); while (nib() !== 15); }
  }

  function list(): Node[] {
    if (++depth > 80) throw new Error('lồng quá sâu')
    const out: Node[] = []
    while (p < d.length) {
      const tag = u8(), type = five ? tag : tag & 15
      if (!type) { depth--; return out }
      const opts = () => { const o = five ? u8() : tag >> 4; if (o & 8) nudge(); return o }
      switch (type) {
        case 1: {
          const o = opts()
          if (o & 4) u16()
          if (o & 2) ruler()
          out.push({ k: 'line', none: !!(o & 1), items: o & 1 ? [] : list() }); break
        }
        case 2: {
          const o = five ? u8() : tag >> 4, dy = o & 8 ? nudge() : 0, face = u8() - 128
          let code = five && o & 0x20 ? -1 : u16()
          if (five) { const pos = o & 4 ? u8() : o & 0x10 ? u16() : 0; if (code < 0) code = pos }
          const f = (face < 0 ? (five ? styles[-face - 1] : old.get(face)) : five ? prefs[face - 1] : old.get(face)) ?? { font: '', italic: false }
          const emb: number[] = []
          if (o & (five ? 1 : 2)) for (let t = u8(); t; t = u8()) {
            if ((five ? t : t & 15) !== 6) { if (t >= 10 && t <= 14) continue; throw new Error('dấu trên chữ lạ') }
            if ((five ? u8() : t >> 4) & 8) nudge()
            emb.push(u8())
            if (!five) p++
          }
          out.push({ k: 'char', face, code, emb, ...f, shift: script && Math.abs(dy) >= 32 ? Math.sign(dy) : 0 }); break
        }
        case 3: {
          opts()
          let sel = u8(), v = u8()
          if (five && v & 0x80) v = (v & 0x7f) | (u8() << 8)
          u8()
          if (!five) [sel, v] = fromV3(sel, v)
          out.push({ k: 'tmpl', sel, v, kids: list() }); break
        }
        case 4: { const o = opts(), align = u8(); u8(); if (o & 2) ruler(); out.push({ k: 'pile', align, kids: list() }); break }
        case 5: {
          opts(); u8()
          const align = u8(); u8()
          const rows = u8(), cols = u8()
          const lines = (n: number) => { const b = Array.from({ length: (n + 4) >> 2 }, u8); return Array.from({ length: n + 1 }, (_, i) => (b[i >> 2] >> ((i & 3) * 2)) & 3) }
          const rowLine = lines(rows), colLine = lines(cols)
          out.push({ k: 'matrix', align, rows, cols, rowLine, colLine, kids: list() }); break
        }
        case 7: ruler(); break
        case 8:
          if (five) { const font = fonts[uint() - 1] ?? ''; styles.push({ font, italic: !!(u8() & 2) }) }
          else { const f = u8() - 128, s = u8(); old.set(f, { font: str(), italic: !!(s & 1) }) }
          break
        case 9: { script = false; const s = u8(); if (s === 101) u16(); else if (s === 100) { u8(); u16() } else u8(); break }
        case 10: case 11: case 12: case 13: case 14: script = type === 11 || type === 12; break
        case 15: uint(); break
        case 16: { const o = u8(); p += o & 1 ? 8 : 6; if (o & 4) str(); break }
        case 17: uint(); fonts.push(str()); break
        case 18: { u8(); dims(); dims(); for (let n = u8(); n > 0; n--) { const i = u8(); prefs.push(i ? { font: fonts[i - 1] ?? '', italic: !!(u8() & 2) } : { font: '', italic: false }) } break }
        case 19: str(); break
        default: if (type < 100) throw new Error('bản ghi lạ'); { const n = uint(); p += n }
      }
    }
    if (depth > 1) throw new Error('thiếu phần cuối')
    return out
  }
  return list()
}

// --------------------------------------------------------- Cây -> LaTeX
const FN = /^(sin|cos|tan|cot|sec|csc|log|ln|lg|lim|max|min|exp|sinh|cosh|tanh|coth|arcsin|arccos|arctan|det|gcd|sup|inf|dim|ker|deg|arg|Pr)$/
const NOT: Record<string, string> = { '=': '\\ne ', '∈': '\\notin ', '⊂': '\\not\\subset ', '⊆': '\\nsubseteq ', '≡': '\\not\\equiv ', '<': '\\nless ', '>': '\\ngtr ', '≤': '\\nleq ', '≥': '\\ngeq ', '∃': '\\nexists ', '∥': '\\nparallel ', '~': '\\nsim ', '∼': '\\nsim ' }
const CH: Record<number, string> = {
  0xb2: '{}^{2}', 0xb3: '{}^{3}', 0xb9: '{}^{1}', 0xba: '°', 0xd8: '\\varnothing ', 0xf8: '\\varnothing ', 0x2018: "'", 0x2019: "'", 0xb4: "'", 0x2032: "'", 0x2033: "''", 0x2034: "'''", 0x2020: '\\dagger ', 0x2030: '\\text{‰}', 0x212b: '\\text{Å}',
  0x22a5: '\\perp ', 0x22a4: '\\top ', 0x2284: '\\not\\subset ', 0x2285: '\\not\\supset ', 0x2247: '\\ncong ', 0x2262: '\\not\\equiv ', 0x2249: '\\not\\approx ', 0x2204: '\\nexists ', 0x220d: '\\ni ', 0x221a: '\\surd ', 0x2236: ':', 0x2234: '\\therefore ', 0x2235: '\\because ', 0x22c6: '\\star ', 0x22c4: '\\diamond ', 0x21c5: '\\upharpoonleft\\!\\downharpoonright ', 0x2312: '\\frown ',
  0x25b2: '\\blacktriangle ', 0x25bc: '\\blacktriangledown ', 0x25bd: '\\triangledown ', 0x25a0: '\\blacksquare ', 0x25cb: '\\bigcirc ', 0x25ca: '\\lozenge ', 0x25cf: '\\bullet ',
  0x2212: '-', 0x2013: '-', 0x2010: '-', 0x5c: '\\backslash ', 0x7b: '\\{', 0x7d: '\\}', 0x25: '\\%', 0x26: '\\&', 0x23: '\\#', 0x5f: '\\_', 0x5e: '\\wedge ', 0x7e: '\\sim ', 0x24: '', 0x60: "'",
  0x20: '~', 0xa0: '~', 0x2009: '\\,', 0x200a: '\\,', 0x2002: '~', 0x2003: '\\quad ', 0x2005: '\\:', 0x205f: '\\:', 0x200b: '', 0xfeff: '', 0x09: '\\quad ',
  0xef00: '', 0xef01: '', 0xef02: '\\,', 0xef03: '\\:', 0xef04: '\\;', 0xef05: '\\quad ', 0xef06: '\\qquad ', 0xef07: '', 0xef08: '',
  0x2016: '\\|', 0x2225: '\\parallel ', 0x2223: '\\mid ', 0x2206: '\\Delta ', 0x2126: '\\Omega ', 0xb5: '\\mu ', 0x2215: '/', 0x2044: '/', 0x2217: '*', 0x22c5: '\\cdot ', 0xb7: '\\cdot ', 0x2219: '\\cdot ', 0x2022: '\\bullet ', 0xe98f: '\\cdot ',
  0x2205: '\\varnothing ', 0x3a6: '\\Phi ', 0x2026: '\\ldots ', 0x22ef: '\\cdots ', 0x22ee: '\\vdots ', 0x22f1: '\\ddots ', 0x2329: '\\langle ', 0x232a: '\\rangle ', 0x3008: '\\langle ', 0x3009: '\\rangle ', 0x2218: '\\circ ', 0x2103: '°\\text{C}',
  0x25a1: '\\square ', 0x25b3: '\\triangle ', 0x2220: '\\angle ', 0x2221: '\\measuredangle ', 0x210f: '\\hbar ', 0x2113: '\\ell ', 0x2322: '\\frown ', 0x2321: '', 0x2a7d: '\\leqslant ', 0x2a7e: '\\geqslant ', 0x21cc: '\\rightleftharpoons ', 0x21c4: '\\rightleftarrows ',
  0xe90b: '\\supseteq ', 0xe90c: '\\subseteq ', 0xe922: '\\lesseqgtr ', 0xe92d: '\\gtreqless ', 0xe932: '\\lesssim ', 0xe933: '\\gtrsim ', 0xe93a: '\\precsim ', 0xe93b: '\\succsim ', 0xea06: '\\nleq ', 0xea07: '\\ngeq ', 0xea0b: '\\nsupseteq ', 0xea0c: '\\nsubseteq ', 0xea42: '\\nsubseteq ', 0xea43: '\\nsupseteq ', 0xea44: '\\subsetneq ', 0xea45: '\\supsetneq ',
  0xeb01: '\\rightleftarrows ', 0xeb02: '\\rightleftarrows ', 0xed10: '\\mathrm{d}', 0xed11: '\\mathrm{e}', 0xed12: '\\mathrm{i}', 0xed13: '\\mathrm{j}', 0xed16: '\\mathrm{D}',
}
/** Đổi ký hiệu Unicode mà KaTeX không biết sang lệnh LaTeX (dùng chung cho Equation của Word) */
export const uniTex = (s: string) => s.replace(/[\u00a1-\uffff]/g, (c) => CH[c.charCodeAt(0)] ?? c)
const ABC52 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const BIG: Record<string, string> = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '∪': '\\bigcup', '∩': '\\bigcap' }
const FENCE: Record<number, string> = { 0x28: '(', 0x29: ')', 0x5b: '[', 0x5d: ']', 0x7b: '\\{', 0x7d: '\\}', 0x7c: '|', 0x2223: '|', 0x2016: '\\|', 0x2225: '\\|', 0x2329: '\\langle ', 0x232a: '\\rangle ', 0x27e8: '\\langle ', 0x27e9: '\\rangle ', 0x230a: '\\lfloor ', 0x230b: '\\rfloor ', 0x2308: '\\lceil ', 0x2309: '\\rceil ' }
const PAIR = [['\\langle ', '\\rangle '], ['(', ')'], ['\\{', '\\}'], ['[', ']'], ['|', '|'], ['\\|', '\\|'], ['\\lfloor ', '\\rfloor '], ['\\lceil ', '\\rceil ']]
const EMB: Record<number, (x: string) => string> = {
  2: (x) => `\\dot{${x}}`, 3: (x) => `\\ddot{${x}}`, 4: (x) => `\\dddot{${x}}`, 5: (x) => `${x}'`, 6: (x) => `${x}''`, 7: (x) => `\\backprime ${x}`, 8: (x) => `\\tilde{${x}}`, 9: (x) => `\\hat{${x}}`, 10: (x) => NOT[x.trim()] ?? `\\not{${x}}`,
  11: (x) => `\\vec{${x}}`, 12: (x) => `\\overleftarrow{${x}}`, 13: (x) => `\\overleftrightarrow{${x}}`, 14: (x) => `\\overrightharpoon{${x}}`, 15: (x) => `\\overleftharpoon{${x}}`, 16: (x) => (x === 'h' ? '\\hbar ' : `\\cancel{${x}}`), 17: (x) => `\\overline{${x}}`, 18: (x) => `${x}'''`,
  19: (x) => `\\overgroup{${x}}`, 20: (x) => `\\overset{\\smile}{${x}}`, 25: (x) => `\\underset{.}{${x}}`, 26: (x) => `\\underset{..}{${x}}`, 27: (x) => `\\underset{...}{${x}}`, 28: (x) => `\\underset{....}{${x}}`, 31: (x) => `\\underset{\\frown}{${x}}`, 36: (x) => `\\underset{\\rightharpoonup}{${x}}`, 37: (x) => `\\underset{\\leftharpoonup}{${x}}`, 21: (x) => `\\xcancel{${x}}`, 22: (x) => `\\cancel{${x}}`, 23: (x) => `\\bcancel{${x}}`, 24: (x) => `\\ddddot{${x}}`, 29: (x) => `\\underline{${x}}`, 30: (x) => `\\utilde{${x}}`, 32: (x) => `\\undergroup{${x}}`, 33: (x) => `\\underrightarrow{${x}}`, 34: (x) => `\\underleftarrow{${x}}`, 35: (x) => `\\underleftrightarrow{${x}}`,
}

const escText = (s: string) => s.normalize('NFC').replace(/[$\\]/g, '').replace(/([{}%#&_])/g, '\\$1').replace(/\^/g, '\\textasciicircum{}').replace(/~/g, '\\textasciitilde{}')
function charTex(c: Char): string {
  let { code } = c
  if (c.face === 24 && code >> 8 === 0xeb) code += 0x400 // mã khoảng trắng của bản 3
  // Phông tiếng Việt đời cũ (.VnTime, VNI-Times) dùng bảng mã riêng: không đoán chữ có dấu
  if (code > 0x7e && code < 0x2000 && /^(\.vn|vni)/i.test(c.font)) throw new Error('phông tiếng Việt đời cũ')
  if (code >= 0xf020 && code <= 0xf07e && c.face < 0) code -= 0xf000
  const math = code >= 0xf000 && code < 0xf034 ? ['mathfrak', 0xf000] as const : code >= 0xf080 && code < 0xf0b4 ? ['mathbb', 0xf080] as const : code >= 0xf100 && code < 0xf134 ? ['mathscr', 0xf100] as const : null
  if (math) return `\\${math[0]}{${ABC52[code - math[1]]}}`
  if (code in CH) return CH[code]
  if (code < 0x20 || (code >= 0xe000 && code < 0xf900)) throw new Error('ký tự lạ')
  const s = String.fromCharCode(code)
  return c.face === 7 && /[\p{L}\d]/u.test(s) ? `\\${/[A-Za-z\d]/.test(s) ? 'mathbf' : 'boldsymbol'}{${s}}` : s
}
const isText = (c: Char) => (c.face === 1 || c.face === 12 || (c.face < 0 && !c.italic && !/symbol|extra/i.test(c.font))) && !c.emb.length && !c.shift && (c.code < 0x250 || c.code >> 8 === 0x1e) && !(c.code in CH && c.code > 0x7e)
const letter = (c: Char) => (c.code > 64 && c.code < 91) || (c.code > 96 && c.code < 123)

function seq(items: Node[], small: boolean): string {
  const attach = (sub: string, sup: string, before: boolean) => {
    const s = (sub && `_{${sub}}`) + (sup && `^{${sup}}`)
    if (!s) return
    const prime = /'$/.test(out) && !hang
    out += (before || [...'_^'].some((c) => s.includes(c + '{') && hang.includes(c)) ? '{}' : '') + s
    hang = (sub && '_') + (sup || prime ? '^' : '')
  }
  let out = '', hang = '' // hang: các chỉ số vừa gắn vào chữ đứng trước, để tránh "x^2^3"
  const add = (s: string) => { if (s) { if (/^'/.test(s) && hang.includes('^')) out += '{}'; out += s; hang = '' } }
  for (let i = 0; i < items.length; i++) {
    const n = items[i]
    if (n.k === 'char' && n.shift) { // số mũ, chỉ số tạo bằng cách thu nhỏ rồi kéo lệch chữ
      let j = i
      for (let c = items[j]; c?.k === 'char' && c.shift === n.shift; c = items[++j]);
      const x = seq(items.slice(i, j).map((c) => ({ ...(c as Char), shift: 0 })), true).trim()
      i = j - 1
      attach(n.shift > 0 ? x : '', n.shift < 0 ? x : '', false)
    } else if (n.k === 'char') {
      const run = (ok: (c: Char) => boolean) => { let s = '', j = i; for (let c = items[j]; c && c.k === 'char' && !c.shift && ok(c); c = items[++j]) s += String.fromCharCode(c.code); return [s, j] as const }
      if (isText(n)) {
        const [s, j] = run(isText)
        charTex(n)
        for (const c of items.slice(i, j)) charTex(c as Char)
        i = j - 1
        add(/^[\d.,;:()+=<>/! -]*$/.test(s) ? [...s].map((x) => CH[x.charCodeAt(0)] ?? x).join('') : `\\text{${escText(s)}}`)
      } else if (n.face === 2 && letter(n) && !n.emb.length) {
        const [s, j] = run((c) => c.face === 2 && letter(c) && !c.emb.length)
        i = j - 1
        add(FN.test(s) ? `\\${s} ` : s.length > 1 && /^[a-z]/.test(s) ? `\\operatorname{${s}}` : `\\mathrm{${s}}`)
      } else add(n.emb.reduce((x, e) => { const f = EMB[e]; if (!f) throw new Error('dấu lạ'); return f(x) }, charTex(n)))
    } else if (n.k === 'tmpl' && n.sel >= T.SUB && n.sel <= T.SUBSUP) {
      const [sub, sup] = slots(n, true)
      attach(sub, sup, !!(n.v & 1))
    } else add(node(n, small))
  }
  return out
}
const slots = (t: Tmpl, small: boolean) => t.kids.filter((x) => x.k !== 'char').map((x) => node(x, small).trim().replace(/^~+$/, ''))
const LCR = (a: number) => (a === 1 || a === 4 ? 'l' : a === 3 ? 'r' : 'c')

function node(n: Node, small: boolean): string {
  switch (n.k) {
    case 'char': return seq([n], small)
    case 'line': return seq(n.items, small)
    case 'pile': return n.kids.length === 1 ? node(n.kids[0], small) : `\\begin{array}{${LCR(n.align)}}${n.kids.map((x) => node(x, small)).join('\\\\')}\\end{array}`
    case 'matrix': {
      const cells = n.kids.filter((x) => x.k !== 'char').map((x) => node(x, small)), bar = (i: number) => (n.colLine[i] ? '|' : ''), rule = (i: number) => (n.rowLine[i] ? '\\hline ' : '')
      const cols = bar(0) + Array.from({ length: n.cols }, (_, i) => LCR(n.align) + bar(i + 1)).join('')
      const rows = Array.from({ length: n.rows }, (_, r) => rule(r) + cells.slice(r * n.cols, (r + 1) * n.cols).join('&'))
      return `\\begin{array}{${cols}}${rows.join('\\\\')}${n.rowLine[n.rows] ? '\\\\\\hline ' : ''}\\end{array}`
    }
    case 'tmpl': return tmpl(n, small)
  }
}

function tmpl(t: Tmpl, small: boolean): string {
  const { sel, v } = t, s = slots(t, small || sel === T.ARROW), a = s[0] ?? '', b = s[1] ?? ''
  const chars = t.kids.filter((x): x is Char => x.k === 'char')
  const limits = (lo: string, up: string) => (lo && `_{${lo}}`) + (up && `^{${up}}`)
  const small2 = () => { const [, lo = '', up = ''] = slots(t, true); return [lo, up] as const }
  if (sel <= 8) {
    if (sel === 8) return `\\left${v & 1 ? '[\\!\\left[' : '.\\left.'}${a}\\right${v & 2 ? ']\\!\\right]' : '.\\right.'}`
    const L = v & 1, R = v & 2, given = chars.map((x) => FENCE[x.code]), ok = given.length === (L ? 1 : 0) + (R ? 1 : 0) && given.every(Boolean)
    const l = L ? (ok ? given[0] : PAIR[sel][0]) : '.', r = R ? (ok ? given[given.length - 1] : PAIR[sel][1]) : '.'
    return `\\left${l}${a}\\right${r}`
  }
  switch (sel) {
    case T.INTERVAL: return `\\left${'()[]'[v & 3]}${a}\\right${'()[]'[(v >> 4) & 3]}`
    case T.ROOT: { const d = slots(t, true)[1]; return d ? `\\sqrt[{${d}}]{${a}}` : `\\sqrt{${a}}` }
    case T.FRACT: return v & 2 ? `{${a}}/{${b}}` : `\\${small ? 'frac' : v & 1 ? 'tfrac' : 'dfrac'}{${a}}{${b}}`
    case T.UBAR: return v & 1 ? `\\underline{\\underline{${a}}}` : `\\underline{${a}}`
    case T.OBAR: return v & 1 ? `\\overline{\\overline{${a}}}` : `\\overline{${a}}`
    case T.ARROW: {
      const name = v & 2 ? 'xrightleftharpoons' : v & 1 ? 'xtofrom' : (v & 0x30) === 0x30 ? 'xleftrightarrow' : v & 0x10 ? 'xleftarrow' : 'xrightarrow'
      return `\\${name}${b && `[${b.includes(']') ? `{${b}}` : b}]`}{${a}}`
    }
    case T.INTEG: { const [lo, up] = small2(), sign = v & 0xc ? ['\\oint', '\\oint', '\\oiint', '\\oiiint'][v & 3] : ['\\int', '\\int', '\\iint', '\\iiint'][v & 3]; return `${sign}${v & 0x40 ? '\\limits' : ''}${limits(lo, up)} ${a}` }
    case 16: case 17: case 18: case 19: case 20: { const [lo, up] = small2(); return `${['\\sum', '\\prod', '\\coprod', '\\bigcup', '\\bigcap'][sel - 16]}${v & 0x40 ? '\\limits' : '\\nolimits'}${limits(lo, up)} ${a}` }
    case T.INTOP: case T.SUMOP: {
      const [lo, up] = small2(), op = chars.length ? seq(chars, small) : s[3] ?? ''
      return `${BIG[op.trim()] ?? `\\mathop{${op}}`}${sel === T.SUMOP ? '\\limits' : '\\nolimits'}${limits(lo, up)} ${a}`
    }
    case T.LIM: {
      const [lo, up] = small2()
      if (/^\\(lim|max|min|sup|inf)$/.test(a)) return `${a}\\limits${limits(lo, up)} `
      const u = up ? `\\overset{${up}}{${a}}` : a
      return lo ? `\\underset{${lo}}{${u}}` : u
    }
    case T.HBRACE: case T.HBRACK: { const w = slots(t, true)[1] ?? ''; return v & 1 ? `\\overbrace{${a}}${w && `^{${w}}`}` : `\\underbrace{${a}}${w && `_{${w}}`}` }
    case T.LDIV: { const x = `\\overline{\\left)${a}\\right.}`; return b ? `\\overset{${b}}{${x}}` : x }
    case T.DIRAC: return v === 1 ? `\\left\\langle ${a}\\right|` : v === 2 ? `\\left|${b || a}\\right\\rangle ` : `\\left\\langle ${a}\\middle|${b}\\right\\rangle `
    case T.VEC: {
      const w = (v & 3) === 1 ? 'left' : (v & 3) === 3 ? 'leftright' : 'right'
      if (v & 8) return `\\over${w === 'left' ? 'left' : 'right'}harpoon{${a}}`
      return v & 4 ? `\\under${w}arrow{${a}}` : w === 'right' && /^[A-Za-z\d]$/.test(a) ? `\\vec{${a}}` : `\\over${w}arrow{${a}}`
    }
    case T.TILDE: return `\\widetilde{${a}}`
    case T.HAT: return `\\widehat{${a}}`
    case T.ARC: return `\\overgroup{${a}}`
    case 35: return a
    case T.STRIKE: return `\\${(v & 6) === 6 ? 'xcancel' : v & 4 ? 'bcancel' : 'cancel'}{${a}}`
    case T.BOX: return (v & 0x1e) === 0x1e ? `\\boxed{${a}}` : a
  }
  throw new Error('khuôn mẫu lạ')
}

export function mtefTex(d: Uint8Array): string { return parse(d).map((n) => node(n, false)).join('').replace(/[ \n]+/g, ' ').replace(/^[~ ]+|[~ ]+$/g, '') }

/** Đối tượng OLE hoặc ảnh WMF/EMF -> LaTeX. '' nếu công thức trống, null nếu không có công thức hoặc không đọc được. */
export function mathTypeTex(d: Uint8Array): string | null {
  try {
    const ole = oleStream(d, 'Equation Native')
    if (ole) { const v = new DataView(ole.buffer, ole.byteOffset), h = v.getUint16(0, true), n = v.getUint32(8, true); return mtefTex(ole.subarray(h, n && h + n <= ole.length ? h + n : undefined)) }
    const img = mtefInImage(d)
    return img && mtefTex(img)
  } catch { return null }
}
