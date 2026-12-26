import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readdirSync, readFileSync } from 'node:fs'

// Bộ giải mã ảnh cho đề PDF quét từ máy scan, chỉ tải khi giáo viên mở tệp PDF
const dir = 'node_modules/pdfjs-dist/wasm/', wasm = readdirSync(dir).filter((f) => /^(jbig2|openjpeg|qcms)|^LICENSE/.test(f))
const pdfWasm = (): Plugin => ({
  name: 'pdf-wasm',
  configureServer: (s) => void s.middlewares.use('/pdfwasm/', (q, r, next) => {
    const f = q.url!.slice(1).split('?')[0]
    if (!wasm.includes(f)) return next()
    r.setHeader('Content-Type', f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'); r.end(readFileSync(dir + f))
  }),
  generateBundle() { for (const f of wasm) this.emitFile({ type: 'asset', fileName: 'pdfwasm/' + f, source: readFileSync(dir + f) }) },
})

// base './' + HashRouter: chạy đúng với mọi tên kho GitHub mà không cần sửa cấu hình.
// target: điện thoại đời cũ của học sinh. Mặc định của Vite viết @media (width<=1000px), iPhone dưới iOS 16.4 không hiểu
// nên mất hết bố cục điện thoại.
export default defineConfig({ base: './', plugins: [react(), pdfWasm()], build: { target: ['chrome87', 'edge88', 'firefox98', 'safari15.4', 'ios15.4'] } })
