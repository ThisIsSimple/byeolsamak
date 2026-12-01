import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const here = (file: string) => resolve(import.meta.dirname, file)
const API_DEV = 'http://localhost:3000'

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: here('index.html'),
        read: here('read.html'),
        compatibility: here('compatibility.html'),
      },
    },
  },
  server: {
    port: 5173,
    // VITE_API_BASE_URL이 비어 있으면 화면은 같은 출처로 부르고, 개발 서버가 API로 넘긴다.
    proxy: {
      '/v1': API_DEV,
      '/api': API_DEV,
    },
  },
})
