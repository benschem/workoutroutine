# Gym

Personal, single-user gym session PWA. Phase 1 in progress — foundation (pure logic + tests + scaffold) is in place; UI and timer island land in Parts 2 and 3.

See [`BRIEF.md`](./BRIEF.md) and [`PLAN.md`](./PLAN.md) for the full spec and the multi-part execution plan.

## Develop

```sh
pnpm install
pnpm dev      # http://localhost:4321/g-PATHTOKEN/
pnpm test     # vitest run
pnpm check    # astro check
```

Deploy instructions (Caddyfile + bcrypt hash + rsync) are added in Part 3.
