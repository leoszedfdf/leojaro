# Running Discord Bot on Coaade - Step by Step

## ⚠️ CRITICAL: Database Requirement

**Your Coaade account is on the FREE PLAN which does NOT include PostgreSQL.**

This bot REQUIRES PostgreSQL to run. You have 2 options:

### Option A: Upgrade Coaade Plan (Easiest)
1. Upgrade to a paid Coaade plan
2. Go to Database tab in Coaade
3. Create a PostgreSQL database
4. It will auto-add DATABASE_URL to your environment

### Option B: Use External PostgreSQL (Free Alternatives)
Use one of these FREE PostgreSQL providers:

**Supabase** (Recommended)
1. Go to https://supabase.com/
2. Create free account + new project
3. Wait for database to provision (~2 min)
4. Go to Project Settings → Database
5. Copy "Connection string" (URI format)
6. Replace `[YOUR-PASSWORD]` with your password

**Neon** (Fastest)
1. Go to https://neon.tech/
2. Sign up with GitHub
3. Create new project
4. Copy connection string immediately shown

**Railway**
1. Go to https://railway.app/
2. New Project → Provision PostgreSQL
3. Copy DATABASE_URL from variables tab

---

## Setup Steps

### 1. Get Your Discord Bot Token

1. Open https://discord.com/developers/applications
2. Click your application (or create new)
3. Go to **Bot** tab
4. Click **Reset Token** → Copy the token
5. **IMPORTANT:** Under "Privileged Gateway Intents" enable:
   - ✅ SERVER MEMBERS INTENT
   - ✅ MESSAGE CONTENT INTENT
6. Click **Save Changes**

### 2. Invite Bot to Your Server

1. In Developer Portal, go to **OAuth2** → **URL Generator**
2. Select scopes:
   - ✅ `bot`
   - ✅ `applications.commands`
3. Select bot permissions:
   - ✅ View Channels
   - ✅ Send Messages
   - ✅ Read Message History
   - ✅ Moderate Members
   - ✅ Manage Nicknames
   - ✅ Manage Roles
   - ✅ Ban Members
   - ✅ Manage Messages
4. Copy generated URL → Open in browser → Select your server

**CRITICAL:** After inviting, go to Server Settings → Roles and drag the bot role ABOVE any roles you want it to manage!

### 3. Configure Environment Variables

Edit the `.env` file in this project:

```bash
# Replace with YOUR bot token from step 1
DISCORD_BOT_TOKEN=YOUR_ACTUAL_TOKEN_HERE

# Replace with YOUR database URL from Option A or B above
DATABASE_URL=postgresql://user:password@host:5432/database

# Port (Coaade sets this automatically on deploy)
PORT=3000
```

### 4. Install Dependencies

In Coaade terminal:
```bash
pnpm install
```

### 5. Build the Project

```bash
pnpm run build
```

### 6. Run the Bot

**Development (in terminal):**
```bash
# Quick start script
./start.sh

# Or manually
pnpm --filter @workspace/api-server run dev
```

**Production (deploy):**
1. Make sure `.env` has correct values
2. Click **Deploy** button in Coaade
3. Bot will start automatically and stay running 24/7

---

## ✅ Verification Checklist

After starting, check these:

**Discord Connection:**
- [ ] Bot shows as online (green) in your server
- [ ] No connection errors in terminal

**Commands Work:**
- [ ] Try `?ping` or `?serverinfo` in a channel
- [ ] Slash commands appear when typing `/`
- [ ] Bot responds to commands

**Permissions:**
- [ ] Bot role is HIGH in role list (above managed roles)
- [ ] Bot can see channels you want to moderate
- [ ] Bot can timeout/kick/ban (test with test user)

---

## 🚨 Common Issues

### "Bot doesn't come online"
→ Check DISCORD_BOT_TOKEN is correct
→ Verify Gateway Intents are enabled in Discord Portal
→ Look for error messages in terminal

### "Commands don't respond"
→ Wait 5-10 minutes for slash commands to sync globally
→ Check bot has Send Messages permission in channel
→ Verify role IDs in code match your server roles

### "Cannot timeout/ban users"
→ Bot role must be ABOVE target user's highest role
→ Check Moderate Members / Ban Members permissions
→ Server owner cannot be moderated by bots

### "DATABASE_URL error"
→ You haven't set up a PostgreSQL database yet
→ Follow Option A or B at the top of this guide
→ Make sure connection string is correct in .env

---

## 📝 Role Configuration

The bot is pre-configured for specific role IDs. To use with YOUR server:

1. Open `artifacts/api-server/src/discord-bot.ts`
2. Find role ID constants (search for `MODERATOR_ROLES`)
3. Replace with your server's role IDs:
   - Right-click role in Discord → Copy ID (need Developer Mode on)
4. Rebuild: `pnpm run build`

**Default role IDs to update:**
- Moderator roles
- Admin roles
- Leader roles
- Ban owner role
- Command log channel ID
- Warning log channel ID

---

## 🎯 Next Steps

Once bot is running:

1. **Test basic commands:** `?serverinfo`, `?membercount`, `?roles`
2. **Test moderation:** `?mute @testuser 5m test reason`
3. **Check logs:** Verify command logs appear in configured channel
4. **Configure channels:** Update logging channel IDs for your server
5. **Train staff:** Share command list from README.md

---

## 💡 Tips

- **Keep .env secure:** Never commit it to git (already in .gitignore)
- **Monitor first day:** Watch for errors in terminal/logs
- **Test permissions:** Use test channel to verify bot can moderate
- **Role hierarchy:** Most permission issues = bot role too low
- **24/7 uptime:** Use Coaade Deploy, not just terminal (restarts when IDE closes)

---

Need help? Check:
- `README.md` - Full feature documentation
- `artifacts/api-server/DISCORD_SETUP.md` - Detailed Discord setup
- Discord.js docs: https://discordjs.guide/
