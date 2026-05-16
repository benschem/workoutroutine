import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';

// Obscure-path prefix. Defense-in-depth alongside Caddy basic_auth.
// Rotate by changing this token + rebuilding + re-pinning the home-screen icon.
// Generate a fresh token with: openssl rand -hex 6
const BASE = '/g-PATHTOKEN/';

export default defineConfig({
  output: 'static',
  site: 'https://gym.rocketzip.com.au',
  base: BASE,
  integrations: [svelte()],
});
