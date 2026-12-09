#!/bin/bash

# Discord Bot Quick Start Script

echo "🤖 Discord Moderation Bot - Quick Start"
echo "========================================"
echo ""

# Check for .env file
if [ ! -f ".env" ]; then
    echo "⚠️  .env file not found!"
    echo "Creating .env from .env.example..."
    cp .env.example .env
    echo "✅ Created .env file"
    echo ""
    echo "⚠️  IMPORTANT: Edit .env and add your:"
    echo "   1. DISCORD_BOT_TOKEN (from Discord Developer Portal)"
    echo "   2. DATABASE_URL (PostgreSQL connection string)"
    echo ""
    echo "Run this script again after updating .env"
    exit 1
fi

# Check if DISCORD_BOT_TOKEN is set
if grep -q "YOUR_BOT_TOKEN_HERE" .env || grep -q "your_discord_bot_token_here" .env; then
    echo "⚠️  DISCORD_BOT_TOKEN not configured in .env"
    echo "Please add your bot token from: https://discord.com/developers/applications"
    exit 1
fi

# Check if DATABASE_URL is set
if grep -q "postgresql://user:password@host:port/database" .env; then
    echo "⚠️  DATABASE_URL not configured in .env"
    echo ""
    echo "You need a PostgreSQL database. Options:"
    echo "  A) Upgrade Coaade plan to get PostgreSQL"
    echo "  B) Use external provider (Supabase, Neon, Railway)"
    exit 1
fi

echo "✅ Environment configured"
echo ""

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    echo "📦 Installing dependencies..."
    pnpm install
    if [ $? -ne 0 ]; then
        echo "❌ Installation failed"
        exit 1
    fi
    echo "✅ Dependencies installed"
    echo ""
fi

# Build the project
echo "🔨 Building project..."
pnpm run build
if [ $? -ne 0 ]; then
    echo "❌ Build failed"
    exit 1
fi
echo "✅ Build complete"
echo ""

# Start the bot
echo "🚀 Starting Discord Bot..."
echo "Press Ctrl+C to stop"
echo ""
cd artifacts/api-server
pnpm run start
