---
name: Single Discord bot process
description: Avoid duplicate bot responses caused by simultaneous development and production processes.
---

Only one process should connect to Discord using this bot token at a time. Do not run the API Server development workflow while the published bot is active.

**Why:** Both processes receive the same gateway events and independently execute prefix commands, causing duplicate replies and potentially duplicate moderation actions.

**How to apply:** Before testing against Discord, confirm the production bot is stopped or stop the development API workflow. Keep the mockup preview workflow independent; it does not connect to Discord.
