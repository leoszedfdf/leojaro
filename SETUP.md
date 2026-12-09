# Discord Moderation Bot - Setup Guide

## Prerequisites
This Discord bot requires:
1. **Discord Bot Token** from Discord Developer Portal
2. **PostgreSQL Database** (not available on Coaade free plan)
3. **Node.js** with pnpm package manager

## Quick Start

### 1. Install Dependencies
```bash
pnpm install
```

### 2. Set Up Discord Bot

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Create a new application or select existing one
3. Go to **Bot** section
4. Copy the bot token
5. Under **Privileged Gateway Intents**, enable:
   - ✅ Server Members Intent
   - ✅ Message Content Intent
6. Save changes

### 3. Invite Bot to Your Server

Create an invite URL with these scopes:
- `bot`
- `applications.commands`

Required permissions:
- View Channels
- Send Messages
- Read Message History
- Moderate Members
- Manage Nicknames
- Manage Roles
- Ban Members
- Manage Messages

**Important:** The bot role must be positioned above any roles it needs to manage in your server's role hierarchy.

### 4. Set Up Database

**Option A: Upgrade Coaade Plan (Recommended)**
- Upgrade to a paid plan to get PostgreSQL database
- Run: Create database via Coaade Database tab
- Database URL will be auto-added to .env

**Option B: External PostgreSQL Database**
- Use a service like [Supabase](https://supabase.com/), [Neon](https://neon.tech/), or [Railway](https://railway.app/)
- Get your connection string
- Update `.env` file with your DATABASE_URL

### 5. Configure Environment Variables

Edit the `.env` file:
```env
DISCORD_BOT_TOKEN=your_actual_bot_token_here
DATABASE_URL=postgresql://user:password@host:port/database
PORT=3000
```

### 6. Build and Run

```bash
# Build all packages
pnpm run build

# Run the bot (from api-server directory)
cd artifacts/api-server
pnpm run dev
```

Or run directly:
```bash
cd artifacts/api-server
pnpm run start
```

## Available Commands

### Moderation Commands (Prefix: `?` or slash `/`)
- `?mute @user <time> <reason>` - Mute a user (time: 30s, 5m, 2h, 7d max)
- `?unmute @user <reason>` - Unmute a user
- `?ban @user <reason>` - Ban a user (Leaders+ only)
- `?unban <user-id-or-username> <reason>` - Unban a user (Leaders+ only)
- `?warn @user <category> <reason>` - Issue a warning
- `?warnings @user` - View user warnings
- `?promote @user <reason>` - Promote staff member
- `?demote @user [reason]` - Demote staff member

### Info Commands
- `?whois @user` - User information
- `?messages @user` - User message statistics
- `?serverinfo` - Server information
- `?membercount` - Member count
- `?roles` - List roles

### Utility Commands
- `?afk <reason>` - Set AFK status
- `?8ball <question>` - Ask the magic 8-ball
- `?announce #channel <text>` - Announce to a channel (Leaders+ only)

## Deployment

### For 24/7 Operation
The bot needs to run continuously to maintain Discord gateway connection.

**On Coaade:**
- Deploy the project using the Deploy button
- The bot will start automatically with the API server
- Make sure environment variables are set in deployment

**Configuration:**
The bot stores data in PostgreSQL and maintains some JSON files for AFK status and appeals in `.data/` folder.

## Troubleshooting

### Bot doesn't respond
- Check if DISCORD_BOT_TOKEN is correct in .env
- Verify bot has proper permissions in your server
- Check bot role is high enough in role hierarchy
- Ensure Gateway Intents are enabled

### Database errors
- Verify DATABASE_URL is correct
- Check database is accessible
- Run migrations if needed

### Commands not registering
- Wait a few minutes for Discord to sync slash commands
- Try kicking and re-inviting the bot
- Check bot has applications.commands scope

## Project Structure

```
artifacts/api-server/     # Main bot and API server
  src/
    index.ts             # Entry point
    discord-bot.ts       # Discord bot logic
    app.ts               # Express API server
lib/
  db/                    # Database schemas and connection
  api-zod/               # API validation schemas
```

## Support

For more details, see `artifacts/api-server/DISCORD_SETUP.md`
