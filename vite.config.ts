import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// In development (npm run dev) Vite serves the app on 5173 and forwards every
// API, media and Ad Cloner request to the GenCenter server on 5180.
const SERVER = `http://127.0.0.1:${process.env.PORT || 5180}`

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': SERVER,
      '/media': SERVER,
      '/cloner-data': SERVER,
    },
  },
})
