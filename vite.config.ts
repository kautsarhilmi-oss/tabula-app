import fs from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const canonicalRoot = fs.realpathSync.native(process.cwd());

export default defineConfig({
  root: canonicalRoot,
  plugins: [react()],
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-markdown', 'remark-gfm'],
    exclude: ['@duckdb/duckdb-wasm'],
  },
  server: {
    proxy: {
      '/api/deepseek': {
        target: 'https://api.deepseek.com',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/deepseek/, '/v1'),
      },
      '/api/groq': {
        target: 'https://api.groq.com',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/groq/, '/openai/v1'),
      },
      '/api/gemini': {
        target: 'https://generativelanguage.googleapis.com',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/gemini/, '/v1beta/openai'),
      },
      '/api/gemini-native': {
        target: 'https://generativelanguage.googleapis.com',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/gemini-native/, ''),
      },
      '/api/openrouter': {
        target: 'https://openrouter.ai',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/openrouter/, '/api/v1'),
      },
      '/api/pollinations': {
        target: 'https://text.pollinations.ai',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/pollinations/, ''),
      },
    },
  },
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 3500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@duckdb/duckdb-wasm')) return 'vendor-duckdb';
          if (id.includes('/node_modules/@xlsxflow/')) return 'vendor-excel';
          if (id.includes('/node_modules/mermaid/')) return 'vendor-charts';
          if (id.includes('/node_modules/react/')) return 'vendor-react';
          if (
            id.includes('/node_modules/@ai-sdk/') ||
            id.includes('/node_modules/ai/') ||
            id.includes('/node_modules/zod/')
          ) return 'vendor-ai';
          if (
            id.includes('/node_modules/react-markdown/') ||
            id.includes('/node_modules/remark-') ||
            id.includes('/node_modules/rehype-') ||
            id.includes('/node_modules/unified/') ||
            id.includes('/node_modules/micromark') ||
            id.includes('/node_modules/mdast-') ||
            id.includes('/node_modules/hast-')
          ) return 'vendor-markdown';
        },
      },
    },
  },
});
