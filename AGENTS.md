<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Working safely

Applications can't be taken back, so:

- Never test as a real user or against the production database. Use `npm run dev` (the `dev` database) and the test user from `scripts/seed-test-user.mjs`. See Environments in `docs/architecture.md`.
- Run scripts that need a database as `node scripts/with-env.mjs <env file> <command>`, never with a bare `node --env-file`: the shell may carry production's `DATABASE_URL`, and it wins over the file.
- Production is read-only for you (`.env.prod`, queries only), apart from deploys the user approves.
- If you find a bug that could send a wrong or weaker application, pause sending first (`node scripts/with-env.mjs .env.prod node scripts/pause.mjs on`, with the user's approval), then fix it, then resume.
- Never make the app send something lesser when a step fails (the uploaded resume when tailoring failed, a blank for an answer). Stop that application and say why.
- What makes an application complete is written once, in `src/lib/apply/checklist.ts`, and checked before a browser opens, on the filled form, and after sending (the watchdog, which pauses all sending). Don't weaken or bypass a check to get an application through; a new requirement goes into the checklist and `tests/apply-gate.test.ts`.
- Never ask the user to fix or confirm something that is LeoPad's own fault. A pause after an incomplete application clears through the self-check in `src/lib/apply/recover.ts` (or a release that fixes the cause), not through a button.
- Apply a new migration to dev with `npm run migrate:dev`. It refuses any database not marked 'dev'.

## LeoPad notes

- Read `docs/architecture.md` before changing data flow or the schema.
- All database access goes through `src/lib/core/db.ts`; always pass values as `$n` parameters.
- Migrations in `migrations/` are additive only; never edit one that has shipped.
- Every API route must call `guard()` (or `crossSiteRejection()` for sign-in routes) from `src/lib/core/http.ts`, and scope queries to the signed-in user. Routes under `/api/admin/` call `guardAdmin()` instead; they are the only ones that read other users' data.
- Every AI call passes `onUsage: recordUsage(userId, kind)` (`src/lib/core/usage.ts`), so the admin's cost figures stay complete. A new kind of call gets a new entry in `USAGE_KINDS`.
- Sign-up only works for an email on the access list (`members`) with that person's own invite code. To act as the admin on the dev server, start it with `ADMIN_EMAIL` set to the test user's email; that account can always sign up, which is also how the test user gets onto a new test database. Never write a real person's email into the code or docs: the repository is public.
- `src/lib/` is one folder per feature (see the Layout table in `docs/architecture.md`). Put new code in the folder it belongs to; import `./file` inside a folder and `@/lib/<folder>/<file>` across folders.
- Form adapters in `src/lib/apply/forms/` only read and fill forms. Every answer comes from the answer engine (`src/lib/answers/engine.ts`); add new answer logic to `src/lib/answers/rules.ts` with a test, never to an adapter.
- Anything written to `application_questions.answer` goes through `src/lib/answers/store.ts`, which encrypts it.
- Don't use Next.js server actions: their Origin check fails behind the host's proxy. Use route handlers.
- Run `npm test`, `npm run typecheck` and `npm run lint` before committing. After changing a form adapter, also run `npm run test:forms -- <jobKey>` on a live job of that kind (it fills the form without submitting).
