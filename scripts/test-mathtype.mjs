// Kiểm thử bộ đọc công thức MathType bằng các công thức do MathType tạo ra (scripts/mathtype-mau.json)
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import katex from 'katex'
import { mathTypeTex, mtefTex } from '../src/lib/mathtype.ts'

const { mau } = JSON.parse(await readFile(new URL('./mathtype-mau.json', import.meta.url), 'utf8'))
const bytes = (s) => new Uint8Array(Buffer.from(s, 'base64'))
console.warn = () => {}
for (const m of mau) {
  assert.equal(mtefTex(bytes(m.mtef)), m.tex, m.ten)
  if (m.ole) assert.equal(mathTypeTex(bytes(m.ole)), m.tex, m.ten + ' (OLE)')
  katex.renderToString(m.tex, { throwOnError: true, strict: 'ignore' })
}
console.log('  ✓ đọc đúng', mau.length, 'công thức MathType mẫu')
// Dữ liệu hỏng: phải trả về null hoặc chuỗi, không được treo hay ném lỗi ra ngoài
const ole = bytes(mau.find((m) => m.ole).ole)
let seed = 7
const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
for (let i = 0; i < 1500; i++) { const d = ole.slice(0, i % 3 ? ole.length : rnd(ole.length)); for (let k = 0; k < 8; k++) d[rnd(d.length || 1)] = rnd(256); const r = mathTypeTex(d); assert.ok(r === null || typeof r === 'string') }
assert.equal(mathTypeTex(new Uint8Array(600)), null)
console.log('  ✓ 1500 đối tượng hỏng không làm treo hay lỗi trang')
