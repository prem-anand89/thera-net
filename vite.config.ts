import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import { billPageHtml } from './src/lib/billPageHtml';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const appVersion = (JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as { version: string }).version;

function buildId(): string {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

/**
 * dist/b.html: the app under the words a patient should see. WhatsApp previews a bill link (/b/…) from the page's own head
 * and runs no scripts, so without this it would describe the app. vercel.json serves it for /b/.
 */
function billPageHead(): Plugin {
  return {
    name: 'bill-page-head',
    apply: 'build',
    enforce: 'post',
    closeBundle() {
      const index = path.resolve(__dirname, 'dist/index.html');
      if (!existsSync(index)) return;
      writeFileSync(path.resolve(__dirname, 'dist/b.html'), billPageHtml(readFileSync(index, 'utf8')));
    },
  };
}

export default defineConfig({
  // Shown in the account menu footer ("TheraNet v2.1.0 · abc1234") and the update banner.
  define: { __APP_VERSION__: JSON.stringify(appVersion), __APP_BUILD__: JSON.stringify(buildId()) },
  plugins: [
    react(),
    tailwindcss(),
    billPageHead(),
    VitePWA({
      // The app registers /sw.js itself (src/app/registerServiceWorker.ts):
      // new versions wait for the user instead of reloading tabs.
      registerType: 'prompt',
      injectRegister: false,
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // The ONE web app manifest (index.html no longer links a hand-written one).
      manifest: {
        // What an installed copy is matched by. It is what browsers already used (start_url), so a new name updates the
        // copy on people's phones instead of looking like another app. Never change it.
        id: '/',
        name: 'TheraNet',
        short_name: 'TheraNet',
        description: 'Patient visits, billing, and clinical notes for physiotherapy clinics.',
        start_url: '/',
        display: 'standalone',
        background_color: '#f5f5f4',
        theme_color: '#1e5054',
        // Phones and computers take a new icon for an installed copy only when its address changes: raise `v` here, in
        // index.html and in sw.ts whenever the pictures change.
        icons: [
          { src: '/icon-192.png?v=2', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-512-maskable.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/apple-touch-icon.png?v=2', sizes: '180x180', type: 'image/png', purpose: 'apple touch icon' },
        ],
      },
    })
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Split vendor libraries into stable, independently cacheable chunks.
        // App code changes every deploy; these rarely do — a returning user
        // (the common case for a clinic app) re-downloads only the app chunk.
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-dexie': ['dexie', 'dexie-react-hooks'],
          'vendor-router': ['@tanstack/react-router'],
        },
      },
    },
  },
  server: {
    // Bind to 0.0.0.0 so port-forwarding proxies (Codespaces, containers) can reach it
    host: true,
  },
  test: {
    // Node by default; component tests opt in with `// @vitest-environment jsdom`.
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    testTimeout: 15000,
  },
});
