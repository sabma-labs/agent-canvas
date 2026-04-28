import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Stop Vite from clearing the terminal — Tauri's logs need to stay visible.
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    // Don't watch the Rust source tree.
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  // Prebundle the Tauri API so the webview can resolve it on first import.
  optimizeDeps: {
    include: ['@tauri-apps/api/core'],
  },
})
