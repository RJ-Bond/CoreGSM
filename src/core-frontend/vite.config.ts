import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': process.env.COREGSM_API ?? 'http://localhost:3000', '/badge': process.env.COREGSM_API ?? 'http://localhost:3000', '/widget': process.env.COREGSM_API ?? 'http://localhost:3000' } },
  // `vite preview` serves the built panel with the same proxy to the backend (the speed audit of tools/lighthouse uses it)
  preview: { proxy: { '/api': process.env.COREGSM_API ?? 'http://localhost:3000', '/badge': process.env.COREGSM_API ?? 'http://localhost:3000', '/widget': process.env.COREGSM_API ?? 'http://localhost:3000' } },
  test: {
    // the tests open admin pages on their own, without the admin area that brings its texts
    setupFiles: ['./src/locales/registerAdmin.ts'],
    // `npm run coverage` (and CI) fail when the coverage of the files the tests load falls below the floor: it may only be raised
    coverage: { reporter: ['text-summary', 'text'], thresholds: { statements: 44, branches: 36, functions: 37, lines: 47 } },
  },
  build: {
    rollupOptions: {
      output: {
        // React changes rarely: its own file stays cached in the browser across updates of the panel
        manualChunks: (id) => (/node_modules\/(react|react-dom|scheduler)\//.test(id) ? 'react' : undefined),
      },
    },
  },
});
