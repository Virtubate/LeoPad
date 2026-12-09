<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## LeoPad notes

- Read `docs/architecture.md` before changing data flow or the schema.
- All database access goes through `src/lib/db.ts`; always pass values as `$n` parameters.
- Migrations in `migrations/` are additive only; never edit one that has shipped.
- Every API route must call `guard()` (or `crossSiteRejection()` for sign-in routes) from `src/lib/http.ts`, and scope queries to the signed-in user.
- Don't use Next.js server actions: their Origin check fails behind the host's proxy. Use route handlers.
- Run `npm test`, `npm run typecheck` and `npm run lint` before committing.
