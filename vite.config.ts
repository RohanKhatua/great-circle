import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The main chunk carries the airport table (~4,000 rows) and 110m land on
  // purpose, so the first route draws without a second request (~250 kB gzip).
  build: { chunkSizeWarningLimit: 800 },
});
