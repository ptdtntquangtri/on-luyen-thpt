// Chạy thử toàn bộ hệ thống trên máy, không cần Supabase: npm run demo
import { createServer } from 'vite'
import { createDb } from './db.mjs'
import { seed } from './seed.mjs'

console.log('Đang tạo cơ sở dữ liệu chạy thử...')
const ctx = await createDb()
await seed(ctx)

const api = {
  name: 'demo-api',
  configureServer(server) {
    server.middlewares.use('/rest/v1/rpc/', async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      res.setHeader('Content-Type', 'application/json')
      try {
        res.end(JSON.stringify(await ctx.rpc(req.url.slice(1), JSON.parse(body || '{}'))))
      } catch (e) {
        res.statusCode = e.code === 'PT401' ? 401 : e.code === 'PT403' ? 403 : 400
        res.end(JSON.stringify({ code: e.code, message: e.message }))
      }
    })
  },
}
process.env.VITE_SUPABASE_URL = '/'
process.env.VITE_SUPABASE_KEY = 'demo'
process.env.VITE_DEMO = '1'
const server = await createServer({ plugins: [api], server: { host: true, port: Number(process.env.PORT) || 5173 } })
await server.listen()
server.printUrls()
console.log(`
  Tài khoản dùng thử
    Quản trị   admin / admin123
    Giáo viên  giaovien / giaovien123
    Học sinh   hs01 ... hs24 / hocsinh123   (hs01, hs02 chưa làm bài)
  Mã bài kiểm tra: TOAN26
  Dữ liệu chạy thử sẽ mất khi tắt cửa sổ này.
`)