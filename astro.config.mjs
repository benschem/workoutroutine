import { defineConfig } from 'astro/config';
import { readFileSync, existsSync } from 'node:fs';
import svelte from '@astrojs/svelte';
import AstroPWA from '@vite-pwa/astro';

// Read from .env (see .env.example). Keeps the deployment URL and obscure-path
// token out of the committed repo. Rotate by editing .env, rebuilding,
// redeploying, re-pinning the home-screen icon.
const env = existsSync('.env')
  ? Object.fromEntries(
      readFileSync('.env', 'utf8')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'))
        .map((l) => {
          const i = l.indexOf('=');
          return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
        }),
    )
  : {};
const SITE_URL = process.env.SITE_URL ?? env.SITE_URL;
const BASE_PATH = process.env.BASE_PATH ?? env.BASE_PATH;
const BASE = BASE_PATH || '/';

export default defineConfig({
  output: 'static',
  site: SITE_URL || 'http://localhost:4321',
  base: BASE,
  // Nest the build under BASE so a plain static host (Cloudflare Pages)
  // serves it at the path-token URL with no rewrites. `wrangler pages deploy
  // dist` still takes `dist/`; bare-root requests 404 because nothing lives
  // at `dist/index.html` anymore.
  outDir: './dist' + BASE,
  integrations: [
    svelte(),
    AstroPWA({
      // Never auto-swap the service worker mid-session — a refresh during
      // a workout would discard timer state.
      registerType: 'prompt',
      strategies: 'generateSW',
      base: BASE,
      scope: BASE,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2,webmanifest}'],
        navigateFallback: `${BASE}index.html`,
        // Don't have Workbox attempt runtime caching — everything we need
        // is in the precache.
        runtimeCaching: [],
      },
      manifest: {
        name: 'Gym',
        short_name: 'Gym',
        description: 'Personal gym session timer.',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0a0a0c',
        theme_color: '#0a0a0c',
        icons: [
          {
            src: `${BASE}icons/icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: `${BASE}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: `${BASE}icons/icon-maskable-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
});
