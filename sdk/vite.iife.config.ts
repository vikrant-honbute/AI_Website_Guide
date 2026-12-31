import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: 'src/iife.ts',
      name: 'AIJourney',
      formats: ['iife'],
      fileName: () => 'ai-journey-sdk.iife.js',
    },
  },
});
