// Centralized base-prefix-aware link builder. Every internal navigation
// (Astro pages, Svelte components, window.location assignments) goes through
// this so the obscure-path token can be rotated without code edits.

const BASE: string = import.meta.env.BASE_URL;

export function link(path: string = ''): string {
  if (!path) return BASE;
  const trimmed = path.startsWith('/') ? path.slice(1) : path;
  return BASE + trimmed;
}
