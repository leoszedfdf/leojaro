# Discord bot setup

The moderation bot is started together with the API server and reads its token
from the `DISCORD_BOT_TOKEN` secret. The token is never stored in source code.

## Discord Developer Portal

1. Open the application at <https://discord.com/developers/applications>.
2. Open **Bot**.
3. Under **Privileged Gateway Intents**, enable:
   - **Server Members Intent**
   - **Message Content Intent**
4. Save the changes.
5. Invite the bot to the server with these scopes:
   - `bot`
   - `applications.commands`
6. Grant at least these bot permissions:
   - View Channels
   - Send Messages
   - Read Message History
   - Moderate Members
   - Manage Nicknames
   - Manage Roles

The bot role must be above every role it needs to assign and above members it
needs to mute or rename.

## Keep the bot online 24/7

The development workflow only runs while the Replit workspace is running.
For continuous Discord gateway connection, open **Publishing**, choose
**Reserved VM** (the always-running VM deployment), and publish the project.
The current deployment is Autoscale, which is not the correct target for a
persistent Discord bot.

## Commands

All responses are in English.

- `?mute @user 30m reason`
- `?ban @user reason`
- `?unban user-id-or-full-username reason`
- `?afk reason`
- `?8ball question`
- `?unute @user reason` (also accepted as `?unmute`)
- `?promote @user reason`
- `?demote @user [reason]`
- `?whois @user`
- `?messages @user`
- `?serverinfo`
- `?membercount`
- `?announce #channel text` (Leaders and higher)
- `/mute`
- `/afk`
- `/promote`
- `/demote`
- `/whois`
- `/messages`
- `/serverinfo`
- `/membercount`
- `/announce` (Leaders and higher)
- `/8ball`
- `/unmute`
- `/roles`
- `/warn`
- `/warnings`
- `/ban`
- `/unban`

Mute accepts seconds, minutes, hours, or days up to a maximum of `7d`.

Running `?mute` without the required arguments shows a red usage embed:
`?mute @user <time> <reason>`. Running `?ban` without the required arguments
shows the same style of embed with `?ban @user <reason>`.

`ban` and `unban` are limited to Leaders, Executives, the Co-owner, and the
configured ban-owner role. The ban-owner role is
`1523685493592686793` and is not subject to the two-bans-per-24-hours limit.
Other authorized ban users can issue two bans in a rolling 24-hour window.
Successful bans delete the last seven days immediately and then scan readable
channels to remove older messages in the background. The bot needs **Ban
Members**, **View Channel**, **Read Message History**, and **Manage Messages**
where older messages should be removed.

`unban` accepts either a numeric user ID or an exact username/tag/global name,
followed by a reason.

Promotion and demotion menus only list the configured Moderator,
Administrator, and Leader roles. `promote` excludes roles the member already
has. `demote` lists unused configured roles below the member's current highest
role. Selecting either command replaces the member's previous configured
promotion role while preserving unrelated roles. The server owner can use both
commands.

Warnings use three categories: `1. Server`, `2. Verbal warning`, and
`3. Staff warning`. `?warnings @user` and `/warnings` are available to
moderator+ roles and show a `REMOVE WARNING` button. Only Leaders and higher
can open the delete menu and remove a warning from the history.

Successful warning issues and removals are logged to channel
`1565647800379768963`. Successful bans and unbans are logged to
`1565648018152099901`. The bot needs **View Channel** and **Send Messages**
permissions in both channels.

After a ban, mute, or warning, the affected member receives an appeal button by
DM. The button opens a required text form so the member can explain their appeal;
the appeal request includes both the original moderation reason and the member's
appeal reason. Only Leaders and higher can accept or reject an appeal. Warning
and appeal records are stored in PostgreSQL so they survive deploy restarts;
legacy JSON records are imported once when available.

`whois` is available to every configured mod+ role and shows the username,
display name, user ID, account creation date and age, server join date, bot
status, and current roles.

`messages` is available to every configured mod+ role. It replies immediately
and indexes readable text-channel history in the background when a member is
not cached yet. The bot needs **View Channel** and **Read Message History** in
every channel that should be included.

The command log only records completed actions or successful member lookups;
invalid command attempts, menus that were not submitted, and `8ball` are not
logged.

AFK status is removed when the member sends a message. When a member is
mentioned while AFK, the bot replies with the stored reason. AFK records are
persisted in `.data/discord-afk.json` so a restart does not silently forget
them.
