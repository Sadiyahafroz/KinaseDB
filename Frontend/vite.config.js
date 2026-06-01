import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    allowedHosts: ["kinasedb.raylab.iiitd.edu.in"],
    hmr: false,
    proxy: {
      '/api': 'http://localhost:5002'
    }
  }
})
