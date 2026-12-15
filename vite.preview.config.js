import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist-preview',
    emptyOutDir: true,
    assetsInlineLimit: 100000,
    cssCodeSplit: false,
    lib: {
      entry: 'src/main.js',
      name: 'QMManager',
      formats: ['iife'],
      fileName: () => 'qm-manager.iife.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
