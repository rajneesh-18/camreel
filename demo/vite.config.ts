import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      input: ['index.html', 'radio/index.html', 'lighthouse/index.html', 'plain/index.html'].map((page) => fileURLToPath(new URL(page, import.meta.url))),
    },
  },
  resolve: { alias: [
      { find: /^camreel$/, replacement: fileURLToPath(new URL('../src/index.ts', import.meta.url)) },
      { find: /^camreel\/three$/, replacement: fileURLToPath(new URL('../src/three.ts', import.meta.url)) },
      { find: /^camreel\/three\/debug$/, replacement: fileURLToPath(new URL('../src/three-debug.ts', import.meta.url)) },
      { find: /^camreel\/debug$/, replacement: fileURLToPath(new URL('../src/debug.ts', import.meta.url)) },
    ] },
})
