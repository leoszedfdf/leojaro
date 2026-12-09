# Discord Moderation Bot

An English-language Discord moderation bot with role-gated moderation, warnings, appeals, AFK, and promotion commands.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-server run typecheck` — check the Discord bot and API server
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required secret: `DISCORD_BOT_TOKEN`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/api-server/src/discord-bot.ts` — Discord client, commands, role gates, AFK persistence, and promotion menu
- `artifacts/api-server/DISCORD_SETUP.md` — Discord Developer Portal and invite checklist

## Architecture decisions

- The bot runs inside the existing API server workflow so one always-on service keeps both the health endpoint and Discord gateway connection alive.
- Role IDs are configured as explicit allowlists in the bot source; promotion is additionally limited by Discord role hierarchy.
- AFK state is stored in `.data/discord-afk.json` so it survives normal service restarts.

## Product

- Authorized moderator, administrator, leader, executive, and co-owner roles can use `mute` and `afk`.
- All configured mod+ roles can use `whois` and `messages` for member information and message counts.
- `roles` is public; `warn`, `warnings`, `ban`, and `unban` use moderation role checks.
- Leaders, executives, and the co-owner can use `promote` and choose from manageable server roles.
- Leaders, executives, the co-owner, and role `1523685493592686793` can use `ban` and `unban`; that role has no ban cooldown.
- Both prefix commands and global slash commands are registered.
- Discord command usage is logged to channel `1532298525868687512`.
- Appeals are requested in channel `1551200887123345479`; appeal action buttons intentionally do not have a role gate.

## User preferences

- Bot responses and command descriptions should remain in English.

## Gotchas

- Discord must have Message Content Intent and Server Members Intent enabled or the gateway rejects the bot connection.
- Slash commands are registered globally and may take a short time to appear in Discord after the first login.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
