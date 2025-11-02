import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // This tells Vite to target modern browsers that support import.meta
    target: 'esnext' 
  },
  // This is also needed for import.meta.env to work correctly in development
  esbuild: {
    target: 'esnext'
  }
})
