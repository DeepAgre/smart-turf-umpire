import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const lanCertificatePath = fileURLToPath(new URL('./certs/office-lan.pfx', import.meta.url))
const lanPasswordPath = fileURLToPath(new URL('./certs/office-lan.pass', import.meta.url))
const lanCertificate = existsSync(lanCertificatePath)
  ? {
      pfx: readFileSync(lanCertificatePath),
      passphrase: existsSync(lanPasswordPath) ? readFileSync(lanPasswordPath, 'utf8').trim() : undefined,
    }
  : undefined

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    https: lanCertificate,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/media': 'http://127.0.0.1:8000',
      '/health': 'http://127.0.0.1:8000',
    },
  },
})
