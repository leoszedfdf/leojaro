---
name: Database schema type outputs
description: Keep workspace database declarations in sync after schema changes.
---

After changing database schema exports, rebuild the `lib/db` TypeScript project before typechecking a dependent API package.

**Why:** The API TypeScript project references generated database declaration files, which can remain stale even while the runtime bundler reads the updated source.

**How to apply:** Run `pnpm exec tsc -b lib/db` before the API typecheck whenever a new schema table or export appears missing from `@workspace/db`.
