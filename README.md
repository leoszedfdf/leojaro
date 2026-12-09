# 🤖 Discord Moderation Bot

An English-language Discord moderation bot with comprehensive moderation features, warnings system, appeals, AFK status, and staff promotion commands.

## ⚠️ Important Requirements

### 1. Database Requirement
**This bot requires PostgreSQL**, which is **NOT available on Coaade's free plan**.

You have two options:
- **Option A (Recommended):** Upgrade your Coaade plan to get PostgreSQL
- **Option B:** Use an external PostgreSQL provider:
  - [Supabase](https://supabase.com/) - Free tier available
  - [Neon](https://neon.tech/) - Free tier with 0.5GB
  - [Railway](https://railway.app/) - Free tier available

### 2. Discord Bot Token
You need a bot token from [Discord Developer Portal](https://discord.com/developers/applications)

## 🚀 Quick Start

### Step 1: Install Dependencies
```bash
pnpm install
```

### Step 2: Configure Environment
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```

2. Edit `.env` and add your credentials:
   ```env
   DISCORD_BOT_TOKEN=your_bot_token_from_discord_portal
   DATABASE_URL=postgresql://user:password@host:5432/database
   PORT=3000
   ```

### Step 3: Set Up Discord Bot
Follow the detailed setup in `artifacts/api-server/DISCORD_SETUP.md`:

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Create/select your application
3. Enable these **Gateway Intents** (Bot section):
   - ✅ **Server Members Intent** (REQUIRED)
   - ✅ **Message Content Intent** (REQUIRED)
4. Copy your bot token to `.env`

### Step 4: Invite Bot to Server
Create invite URL with:
- Scopes: `bot` + `applications.commands`
- Permissions:
  - View Channels
  - Send Messages
  - Read Message History
  - Moderate Members (timeout)
  - Manage Nicknames
  - Manage Roles
  - Ban Members
  - Manage Messages

**Important:** Position the bot's role ABOVE any roles it needs to manage!

### Step 5: Run the Bot
```bash
# Option 1: Development mode (with rebuild)
pnpm --filter @workspace/api-server run dev

# Option 2: Build once and run
pnpm run build
cd artifacts/api-server
pnpm run start
```

The bot will:
- Start the API server on PORT (default: 3000)
- Connect to Discord gateway
- Register slash commands globally
- Begin listening for commands

## 📋 Commands

### Moderation Commands
Both prefix (`?`) and slash (`/`) commands are supported:

| Command | Description | Required Role |
|---------|-------------|---------------|
| `?mute @user <time> <reason>` | Timeout a user (max 7d) | Moderator+ |
| `?unmute @user <reason>` | Remove timeout | Moderator+ |
| `?warn @user <category> <reason>` | Issue warning | Moderator+ |
| `?warnings @user` | View warnings (with remove button) | Moderator+ |
| `?ban @user <reason>` | Ban user (2 per 24h limit) | Leaders+ |
| `?unban <id/username> <reason>` | Unban user | Leaders+ |
| `?promote @user <reason>` | Promote staff member | Leaders+ |
| `?demote @user [reason]` | Demote staff member | Leaders+ |

**Time formats:** `30s`, `5m`, `2h`, `7d` (max 7 days)

### Information Commands
| Command | Description | Required Role |
|---------|-------------|---------------|
| `?whois @user` | User info, join date, roles | Moderator+ |
| `?messages @user` | Message count statistics | Moderator+ |
| `?serverinfo` | Server information | Everyone |
| `?membercount` | Server member count | Everyone |
| `?roles` | List server roles | Everyone |

### Utility Commands
| Command | Description | Required Role |
|---------|-------------|---------------|
| `?afk <reason>` | Set AFK status | Everyone |
| `?8ball <question>` | Magic 8-ball | Everyone |
| `?announce #channel <text>` | Post announcement | Leaders+ |

## 🎯 Key Features

### Warning System
- 3 categories: Server warnings, Verbal warnings, Staff warnings
- Persistent storage in PostgreSQL
- Leaders can remove warnings via button interface
- Logged to configured logging channel

### Appeals System
- Users receive appeal button via DM after moderation action
- Required text form for appeal explanation
- Leaders+ can accept/reject appeals
- All appeals stored in database

### Ban System
- Automatic message cleanup (7 days immediate + background scan)
- 2 bans per 24 hours limit (except ban-owner role)
- Logs to dedicated ban channel
- Accepts user ID or username for unbanning

### Promotion System
- Interactive menus for role selection
- Only shows available roles (promote) or current roles (demote)
- Respects Discord role hierarchy
- Single promotion role per member (auto-removes previous)

### AFK System
- Persistent across restarts (`.data/discord-afk.json`)
- Auto-remove when user sends message
- Mention notification with reason

## 🏗️ Project Structure

```
├── artifacts/
│   └── api-server/          # Main bot application
│       ├── src/
│       │   ├── index.ts            # Entry point (server + bot)
│       │   ├── discord-bot.ts      # Bot logic & commands
│       │   ├── app.ts              # Express API server
│       │   └── lib/                # Utilities
│       ├── .data/                  # Runtime data (AFK, appeals)
│       └── DISCORD_SETUP.md        # Detailed setup guide
├── lib/
│   ├── db/                  # Database schemas (Drizzle ORM)
│   ├── api-zod/            # Zod validation schemas
│   └── api-spec/           # OpenAPI specification
└── scripts/                 # Build & utility scripts
```

## 🛠️ Development

### Type Checking
```bash
# Check all packages
pnpm run typecheck

# Check only bot/API server
pnpm --filter @workspace/api-server run typecheck
```

### Database Management
```bash
# Push schema changes (development only)
pnpm --filter @workspace/db run push
```

### Code Generation
```bash
# Regenerate API types from OpenAPI spec
pnpm --filter @workspace/api-spec run codegen
```

### Testing
```bash
# Run tests
pnpm --filter @workspace/api-server run test
```

## 🚢 Deployment

### ⚠️ Coaade Free Plan
Server apps require a **paid Coaade plan** to deploy. For free 24/7 hosting, see **FREE_HOSTING_GUIDE.md**.

### 🆓 Free 24/7 Hosting (Recommended)

**Railway** (Easiest - 5 minutes):
1. Go to https://railway.app → Login with GitHub
2. New Project → Deploy from GitHub → Select `leoszedfdf/leojaro`
3. Add PostgreSQL database (included free)
4. Add `DISCORD_BOT_TOKEN` in Variables
5. Done! ✅

**Other Free Options:**
- **Render** - Free web service + 90-day PostgreSQL
- **Fly.io** - Free tier with PostgreSQL included

📖 **Full guide:** See `FREE_HOSTING_GUIDE.md` for detailed step-by-step instructions for all platforms.

### Deploy to Coaade (Paid Plan)
1. Upgrade to Pro/Team/Enterprise plan
2. Create PostgreSQL database in Database tab
3. Set `DISCORD_BOT_TOKEN` in environment
4. Click **Deploy**

The bot needs to run 24/7 to maintain Discord connection.

### Other Hosting
The bot can run on any Node.js hosting:
- VPS (DigitalOcean, Linode, AWS EC2)
- PaaS (Heroku, Railway, Render, Fly.io)

Requirements:
- Node.js 22+
- PostgreSQL database
- Always-on process (not serverless)

## 🔧 Configuration

### Role IDs
Bot permissions are configured via role IDs in `artifacts/api-server/src/discord-bot.ts`. Update these to match your server:

- Moderator roles
- Administrator roles
- Leader roles
- Executive roles
- Co-owner role
- Ban-owner role (unlimited bans)

### Channel IDs
Configure logging channels in the bot code:
- Command log channel
- Warning log channel
- Ban/unban log channel
- Appeal request channel

## ⚠️ Troubleshooting

### Bot doesn't come online
- ✅ Check `DISCORD_BOT_TOKEN` is correct in `.env`
- ✅ Verify Gateway Intents are enabled in Discord Portal
- ✅ Check bot is invited with correct permissions
- ✅ Look for connection errors in console

### Commands don't work
- ✅ Wait 5-10 minutes for slash commands to sync
- ✅ Verify bot role is above managed roles
- ✅ Check bot has required permissions in channels
- ✅ Ensure role IDs match your server roles

### Database errors
- ✅ Verify `DATABASE_URL` is correct
- ✅ Check database is accessible from your host
- ✅ Ensure PostgreSQL version is 12+

### Permission errors
- ✅ Bot role must be positioned HIGH in role hierarchy
- ✅ Bot needs ALL listed permissions in server settings
- ✅ Check channel-specific permission overrides

## 📚 Stack

- **Runtime:** Node.js 22+
- **Language:** TypeScript 5.9
- **Bot:** Discord.js 14
- **API:** Express 5
- **Database:** PostgreSQL + Drizzle ORM
- **Validation:** Zod
- **Build:** esbuild
- **Package Manager:** pnpm (monorepo)

## 📝 Notes

- All bot responses are in English
- Commands are logged (except `8ball` and invalid attempts)
- AFK data persists in JSON file
- Warnings and appeals stored in PostgreSQL
- Slash commands registered globally
- Both prefix (`?`) and slash (`/`) commands supported

## 🤝 Support

For detailed Discord setup instructions, see:
- `artifacts/api-server/DISCORD_SETUP.md`
- [Discord.js Guide](https://discordjs.guide/)
- [Discord Developer Portal](https://discord.com/developers/docs)

---

**Made with pnpm workspaces + TypeScript + Discord.js**
