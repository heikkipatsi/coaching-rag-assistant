import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Kehityksessä Vite välittää /api-pyynnöt backendille, jolloin selain
    // puhuu vain frontendin kanssa eikä backendiin tarvita CORSia.
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
})
