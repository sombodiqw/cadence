import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { catalogPlugin } from './server/catalogPlugin';

export default defineConfig({
  plugins: [react(), tailwindcss(), catalogPlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
});
