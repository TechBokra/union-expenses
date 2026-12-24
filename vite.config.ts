import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

// Writes the list of built files into dist/sw.js, so the service worker can cache the whole app
// on install and the first offline launch works without a second online visit.
function precacheList(): Plugin {
  let outDir = 'dist'
  let files: string[] = []
  return {
    name: 'sw-precache-list',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir)
    },
    generateBundle(_opts, bundle) {
      files = Object.keys(bundle)
        .filter((f) => f.startsWith('assets/') && /\.(js|css)$/.test(f))
        // Big and rarely used: kept on the phone after the first use instead.
        .filter((f) => !/\/(jspdf|html2canvas|PlatformAdmin)/.test(f))
        .map((f) => '/' + f)
    },
    closeBundle() {
      const sw = resolve(outDir, 'sw.js')
      const src = readFileSync(sw, 'utf8')
      writeFileSync(sw, src.replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files)};`))
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), precacheList()],
  resolve: {
    // jsPDF can load these for HTML and SVG input. We only give it pictures, so they would be dead weight.
    alias: Object.fromEntries(['html2canvas', 'canvg', 'dompurify'].map((m) => [m, resolve(import.meta.dirname, 'src/lib/empty.ts')])),
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change rarely, so keep them in their own files: an app update then
        // re-downloads only the app code, not React or Supabase.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
})
