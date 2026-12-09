import { bigint, boolean, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discordMessageStatsTable = pgTable(
  "discord_message_stats",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    total: bigint("total", { mode: "number" }).notNull().default(0),
    daily: jsonb("daily").$type<Record<string, number>>().notNull().default({}),
    historyIndexed: boolean("history_indexed").notNull().default(false),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.guildId, table.userId] })],
);

export const insertDiscordMessageStatsSchema = createInsertSchema(discordMessageStatsTable);
export type InsertDiscordMessageStats = z.infer<typeof insertDiscordMessageStatsSchema>;
export type DiscordMessageStats = typeof discordMessageStatsTable.$inferSelect;
