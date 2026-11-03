import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The ConnectEd API (server/index.mjs) owns accounts and sessions. Same-origin in dev
  // keeps the session cookie first-party.
  server: { proxy: { '/api': 'http://localhost:8787' } },
})
