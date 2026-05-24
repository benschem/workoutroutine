// Centralized base-prefix-aware link builder. Every internal navigation
// (Astro pages, Svelte components, window.location assignments) goes through
// this so the obscure-path token can be rotated without code edits.
//
// Page routes get a trailing slash appended. Astro generates pages as
// `<route>/index.html`, so a request to `/route` triggers a 308 from the host
// to `/route/`. iOS Safari standalone PWAs sometimes hand 30x redirects off
// to Safari (showing browser chrome instead of staying in the standalone
// shell), so emitting the canonical trailing-slash URL up front avoids the
// hop entirely. Asset paths (anything with a file extension) are left alone.

const BASE: string = import.meta.env.BASE_URL;

export function link(path: string = ''): string {
  if (!path) return BASE;
  const trimmed = path.startsWith('/') ? path.slice(1) : path;
  const queryIdx = trimmed.search(/[?#]/);
  const pathOnly = queryIdx === -1 ? trimmed : trimmed.slice(0, queryIdx);
  const suffix = queryIdx === -1 ? '' : trimmed.slice(queryIdx);
  const hasExtension = /\.[a-z0-9]+$/i.test(pathOnly);
  const needsTrailingSlash = !hasExtension && !pathOnly.endsWith('/');
  return BASE + pathOnly + (needsTrailingSlash ? '/' : '') + suffix;
}
