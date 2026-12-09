---
name: Discord gateway intents
description: Privileged Discord intents required by the moderation bot.
---

The bot requests Discord's Message Content and Server Members privileged intents.

**Why:** Without both intents enabled in the Discord Developer Portal, Discord rejects the gateway connection with “Used disallowed intents,” before any command can run.

**How to apply:** When onboarding or troubleshooting this bot, enable both intents under the application's Bot settings before restarting the API Server workflow.