import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  ...(mode.startsWith('e2e-') ? { cacheDir: `node_modules/.vite-${mode}` } : {}),
}))
