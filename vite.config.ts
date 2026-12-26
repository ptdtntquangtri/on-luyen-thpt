import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' + HashRouter: chạy đúng với mọi tên kho GitHub mà không cần sửa cấu hình.
// target: điện thoại đời cũ của học sinh. Mặc định của Vite viết @media (width<=1000px), iPhone dưới iOS 16.4 không hiểu
// nên mất hết bố cục điện thoại.
export default defineConfig({ base: './', plugins: [react()], build: { target: ['chrome87', 'edge88', 'firefox98', 'safari15.4', 'ios15.4'] } })
