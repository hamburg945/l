import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // 开发时将 API / Socket.IO / 上传请求代理到后端 3000 端口
    proxy: {
      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true
      },
      '/api': {
        target: 'http://localhost:3000'
      },
      '/uploads': {
        target: 'http://localhost:3000'
      }
    }
  },
  build: {
    // 生产构建输出到 public 目录，Express 静态服务直接可用
    outDir: 'public'
  }
});