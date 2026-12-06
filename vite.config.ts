import { defineConfig } from 'vite';

// 纯前端项目：TypeScript + 原生 WebGL2，无运行时框架依赖
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: false,
  },
});
