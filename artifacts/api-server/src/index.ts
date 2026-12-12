import app from "./app";
import { logger } from "./lib/logger";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

/**
 * The bot module opens the PostgreSQL pool at import time, so it is loaded
 * lazily: a missing DATABASE_URL or DISCORD_BOT_TOKEN must not take the HTTP
 * server (and its health check) down with it.
 */
async function startDiscordBotSafely(): Promise<void> {
  try {
    const { startDiscordBot } = await import("./discord-bot");
    await startDiscordBot();
  } catch (error) {
    logger.error(
      { err: error },
      "Discord bot could not start; the API server keeps running. Check DATABASE_URL and DISCORD_BOT_TOKEN.",
    );
  }
}

void startDiscordBotSafely();
