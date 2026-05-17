import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import AstroPWA from '@vite-pwa/astro';

// Obscure-path prefix. Defense-in-depth alongside Caddy basic_auth.
// Rotate by changing this token + rebuilding + re-pinning the home-screen icon.
// Generate a fresh token with: openssl rand -hex 6
const BASE = '/g-PATHTOKEN/';

export default defineConfig({
  output: 'static',
  site: 'https://gym.rocketzip.com.au',
  base: BASE,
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
        globPatterns: [
          '**/*.{js,css,html,svg,png,webp,woff2,webmanifest}',
        ],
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
