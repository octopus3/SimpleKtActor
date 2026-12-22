import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '192.168.10.14',
    port: 5180,
    strictPort: true,
    proxy: {
      '/game': {
        target: 'http://192.168.10.14:20000',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://192.168.10.14:20000',
        changeOrigin: true,
      },
    },
  },
})
