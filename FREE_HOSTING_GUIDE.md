# 🆓 Free 24/7 Discord Bot Hosting Guide

**⚠️ Coaade Free Plan Limitation:**
Server applications (like Discord bots) require a paid Coaade plan to deploy. However, you have several **completely free alternatives** for running your Discord bot 24/7!

---

## Best Free Hosting Options

### 🥇 Option 1: Railway (RECOMMENDED)

**Why Railway:**
- ✅ $5/month free credit (enough for Discord bots)
- ✅ Auto-deploys from GitHub
- ✅ Free PostgreSQL database included
- ✅ Easiest setup (5 minutes)
- ✅ Built-in environment variables
- ✅ Automatic restarts

**Setup Steps:**

1. **Sign Up**
   - Go to https://railway.app
   - Click "Login" → "Login with GitHub"
   - Authorize Railway

2. **Create New Project**
   - Click "New Project"
   - Select "Deploy from GitHub repo"
   - Choose `leoszedfdf/leojaro`

3. **Add PostgreSQL Database**
   - In your project, click "+ New"
   - Select "Database" → "Add PostgreSQL"
   - Railway will create it and add `DATABASE_URL` automatically

4. **Configure Environment Variables**
   - Click on your bot service
   - Go to "Variables" tab
   - Add these:
     ```
     DISCORD_BOT_TOKEN=your_token_from_discord_portal
     ```
   - `DATABASE_URL` and `PORT` are auto-added

5. **Configure Build**
   - Railway auto-detects Node.js
   - It will use your `Procfile` automatically
   - Deploy starts immediately!

6. **Monitor**
   - Check "Deployments" tab for build progress
   - Check "Logs" tab to see bot connecting
   - Look for "Server listening" message

**Cost:** FREE ($5 credit renews monthly, bot uses ~$3-4/month)

---

### 🥈 Option 2: Render

**Why Render:**
- ✅ Completely free web service tier
- ✅ Auto-deploys from GitHub
- ✅ PostgreSQL free for 90 days
- ✅ No credit card required

**Setup Steps:**

1. **Sign Up**
   - Go to https://render.com
   - Sign up with GitHub

2. **Create Web Service**
   - Dashboard → "New +" → "Web Service"
   - Connect your GitHub account
   - Select `leoszedfdf/leojaro` repository

3. **Configure Service**
   ```
   Name: discord-bot
   Region: Choose closest to you
   Branch: main
   Runtime: Node
   
   Build Command:
   pnpm install && pnpm run build
   
   Start Command:
   cd artifacts/api-server && node --enable-source-maps ./dist/index.mjs
   ```

4. **Add PostgreSQL**
   - Dashboard → "New +" → "PostgreSQL"
   - Name it, select free plan
   - Copy the "Internal Database URL"

5. **Environment Variables**
   - In your web service, go to "Environment"
   - Add:
     ```
     DISCORD_BOT_TOKEN=your_token_here
     DATABASE_URL=paste_internal_database_url
     PORT=10000
     ```

6. **Deploy**
   - Click "Create Web Service"
   - Wait for build (5-10 minutes first time)
   - Check logs for "Server listening"

**Cost:** FREE (web service), PostgreSQL free for 90 days then $7/month

---

### 🥉 Option 3: Fly.io

**Why Fly.io:**
- ✅ Free tier: 3 small VMs always-on
- ✅ Free PostgreSQL (3GB storage)
- ✅ CLI-based deployment
- ✅ Fast deploys

**Setup Steps:**

1. **Install Fly CLI**
   ```bash
   # macOS/Linux
   curl -L https://fly.io/install.sh | sh
   
   # Windows
   powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"
   ```

2. **Sign Up**
   ```bash
   fly auth signup
   # Or: fly auth login
   ```

3. **Clone Your Repo Locally**
   ```bash
   git clone https://github.com/leoszedfdf/leojaro.git
   cd leojaro
   ```

4. **Create Fly App**
   ```bash
   fly launch
   ```
   - Say **NO** to PostgreSQL for now
   - Say **YES** to deploy

5. **Add PostgreSQL**
   ```bash
   fly postgres create
   # Choose name: discord-bot-db
   # Select free tier
   ```
   
   Attach to your app:
   ```bash
   fly postgres attach discord-bot-db
   ```

6. **Set Environment Variables**
   ```bash
   fly secrets set DISCORD_BOT_TOKEN="your_token_here"
   ```

7. **Deploy**
   ```bash
   fly deploy
   ```

**Cost:** FREE (within free tier limits)

---

## 🗄️ Database Options (If Not Included)

### Supabase (Free PostgreSQL)
1. Go to https://supabase.com
2. Create new project
3. Wait 2 minutes for provisioning
4. Settings → Database → Copy connection string (URI mode)
5. Replace `[YOUR-PASSWORD]` with your password
6. Use as `DATABASE_URL`

### Neon (Free PostgreSQL)
1. Go to https://neon.tech
2. Sign up with GitHub
3. Create project → Copy connection string instantly
4. Use as `DATABASE_URL`

---

## ⚙️ Configuration Checklist

Before deploying to ANY platform:

### 1. Discord Bot Setup
- [ ] Go to https://discord.com/developers/applications
- [ ] Create/select application
- [ ] Copy bot token
- [ ] Enable **Server Members Intent**
- [ ] Enable **Message Content Intent**
- [ ] Invite bot to server with proper permissions

### 2. Environment Variables
All platforms need these:
```
DISCORD_BOT_TOKEN=your_actual_bot_token
DATABASE_URL=postgresql://user:pass@host:port/db
PORT=3000 (or platform default)
```

### 3. GitHub Repository
- [ ] Code is pushed to GitHub (`leoszedfdf/leojaro`)
- [ ] All files are committed
- [ ] `.env` is NOT in git (already in .gitignore)

---

## 🚀 Which One Should I Choose?

| Platform | Best For | Free Tier | Database | Ease |
|----------|----------|-----------|----------|------|
| **Railway** | Beginners | $5 credit/month | ✅ Included | ⭐⭐⭐⭐⭐ |
| **Render** | Long-term free | Unlimited | 90-day trial | ⭐⭐⭐⭐ |
| **Fly.io** | Power users | 3 VMs | ✅ Included | ⭐⭐⭐ |

**Recommendation:** Start with **Railway** - easiest setup and includes everything you need.

---

## 📊 Monitoring Your Bot

After deployment:

### Check if Bot is Online
1. Look at your Discord server
2. Bot should show as online (green dot)
3. Try a command: `?serverinfo` or `?ping`

### View Logs
- **Railway:** Project → Service → Logs tab
- **Render:** Service → Logs
- **Fly.io:** `fly logs` in terminal

### Common Log Messages
✅ **Good:**
```
Server listening on port 3000
Discord bot logged in as YourBot#1234
```

❌ **Bad:**
```
DATABASE_URL must be set
Error: Incorrect login details
Gateway intents not enabled
```

---

## 🔧 Troubleshooting

### "Bot stays offline"
- Check `DISCORD_BOT_TOKEN` is correct (copy fresh from portal)
- Verify Gateway Intents are enabled
- Look at platform logs for connection errors

### "Database connection failed"
- Check `DATABASE_URL` format is correct
- Verify database is running (not paused)
- Try connecting with external tool (pgAdmin, TablePlus)

### "Build failed"
- Check build logs on platform
- Verify `pnpm install` works locally
- Check `package.json` has all dependencies

### "Commands don't work"
- Wait 10 minutes for Discord to sync slash commands
- Check bot has permissions in channel
- Verify bot role is high in server role list

---

## 💰 Cost Comparison

| Platform | Free Tier | After Free | Upgrade When |
|----------|-----------|------------|--------------|
| Railway | $5 credit/mo | $5 credit used | Never (usually enough) |
| Render | Web: Forever<br>DB: 90 days | DB: $7/mo | After 90 days |
| Fly.io | 3 VMs, 3GB DB | Pay per use | Need more resources |

For a Discord bot with moderate usage, **Railway's free $5/month credit is usually sufficient** and never expires.

---

## 🎯 Quick Start (Railway - 5 Minutes)

1. **Railway:** https://railway.app → Login with GitHub
2. **New Project** → Deploy from GitHub → Select `leoszedfdf/leojaro`
3. **+ New** → Database → PostgreSQL
4. **Bot Service** → Variables → Add `DISCORD_BOT_TOKEN`
5. **Wait 2 minutes** → Check bot is online in Discord
6. **Done!** 🎉

---

## 📱 Mobile Setup

All these platforms work on mobile browsers:
1. Use GitHub mobile app to manage code
2. Use platform's mobile site to monitor
3. Use Discord mobile to test bot

---

## 🆘 Still Need Help?

- **Railway Docs:** https://docs.railway.app
- **Render Docs:** https://render.com/docs
- **Fly.io Docs:** https://fly.io/docs
- **Discord.js Guide:** https://discordjs.guide

---

## ✅ Success!

Once deployed, your bot will:
- ✅ Run 24/7 automatically
- ✅ Auto-restart if it crashes
- ✅ Auto-deploy when you push to GitHub
- ✅ Store data in PostgreSQL permanently
- ✅ Handle all Discord commands

**The bot is production-ready and feature-complete!**

---

**Made for free hosting - No payment required! 🎉**
