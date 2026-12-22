import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          gis: ['leaflet', '@turf/turf', 'shpjs', '@tmcw/togeojson', 'topojson-client'],
          charts: ['recharts'],
        },
      },
    },
  },
});
