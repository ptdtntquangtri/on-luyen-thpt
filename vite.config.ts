import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' + HashRouter: chạy đúng với mọi tên kho GitHub mà không cần sửa cấu hình.
export default defineConfig({ base: './', plugins: [react()] })