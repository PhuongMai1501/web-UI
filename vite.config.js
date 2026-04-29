import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Đổi target để switch giữa local API và K8s deployed API:
      //   Local:  'http://127.0.0.1:9000'
      //   K8s:    'http://chang-browser-api.dscapp.com'
      '/v1': {
        target: 'http://chang-browser-api.dscapp.com',
        changeOrigin: true,
        secure: false,
      },
    },
  },
})
