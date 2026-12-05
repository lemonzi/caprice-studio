import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { agyBridgePlugin } from './src/server/agyBridgePlugin';

const isSingleFile = process.env.SINGLE_FILE === 'true';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    agyBridgePlugin(),
    ...(isSingleFile ? [viteSingleFile()] : []),
  ],
  server: {
    host: '0.0.0.0',
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
  },
  build: {
    outDir: isSingleFile ? 'dist-single' : 'dist',
    target: 'es2022',
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'tests/**/*.test.ts'],
  },
});
