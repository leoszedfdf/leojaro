# 🎯 QUICK START SUMMARY

## What You Have
✅ Discord Moderation Bot extracted and ready
✅ Project structure organized
✅ Documentation created
✅ Setup scripts prepared

## What You Need Before Running

### 1. Discord Bot Token
Get from: https://discord.com/developers/applications
- Create app → Bot section → Copy token
- Enable Gateway Intents (Server Members + Message Content)

### 2. PostgreSQL Database ⚠️
**IMPORTANT:** Free Coaade plan doesn't include PostgreSQL!

**Options:**
- **A)** Upgrade Coaade plan → Create DB in Database tab
- **B)** Use free external DB:
  - Supabase: https://supabase.com (easiest)
  - Neon: https://neon.tech (fastest)
  - Railway: https://railway.app

## To Run the Bot

### Step 1: Configure
Edit `.env` file:
```bash
DISCORD_BOT_TOKEN=your_token_here
DATABASE_URL=postgresql://...
PORT=3000
```

### Step 2: Install & Build
```bash
pnpm install
pnpm run build
```

### Step 3: Start Bot
```bash
./start.sh
```

Or manually:
```bash
cd artifacts/api-server
pnpm run start
```

### Step 4: Deploy (24/7)
**⚠️ Coaade free plan doesn't support server deployments!**

**FREE HOSTING OPTIONS:**
- **Railway** (easiest): https://railway.app - $5 free credit/month
- **Render**: https://render.com - Free tier
- **Fly.io**: https://fly.io - Free VMs

📖 **See FREE_HOSTING_GUIDE.md for complete step-by-step instructions!**

## 📚 Documentation Files

- **COAADE_SETUP.md** - Complete step-by-step guide for Coaade
- **README.md** - Full features, commands, and documentation
- **SETUP.md** - General setup guide (any platform)
- **artifacts/api-server/DISCORD_SETUP.md** - Discord-specific setup

## 🎮 Bot Features

**Moderation:** mute, unmute, ban, unban, warn, warnings
**Staff:** promote, demote (with interactive menus)
**Info:** whois, messages, serverinfo, membercount, roles
**Utility:** afk, 8ball, announce

Both `?prefix` and `/slash` commands supported!

## ⚠️ Important Notes

1. **Bot role must be HIGH** in server role hierarchy (above roles it manages)
2. **Gateway Intents must be ON** in Discord Developer Portal
3. **PostgreSQL is required** - no way around it
4. First run may take 5-10 min for slash commands to register globally

## 🆘 If Something Breaks

**Can't start:**
- Check DISCORD_BOT_TOKEN is correct
- Verify DATABASE_URL is valid
- Run `pnpm install` again

**Bot offline:**
- Check Gateway Intents enabled
- Verify bot token hasn't been reset
- Look for errors in terminal

**Commands don't work:**
- Wait 10 minutes for Discord sync
- Check bot has permissions in channel
- Verify bot role is high enough

## Next Steps

1. ✅ Set up database (Supabase/Neon/upgrade)
2. ✅ Get Discord bot token
3. ✅ Configure .env file
4. ✅ Run `pnpm install`
5. ✅ Run `pnpm run build`
6. ✅ Start with `./start.sh`
7. ✅ Deploy for 24/7 operation

Read **COAADE_SETUP.md** for detailed instructions!

---
Good luck! 🚀
