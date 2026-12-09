import { bigint, integer, pgTable, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discordGiveawaysTable = pgTable("discord_giveaways", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  messageId: text("message_id").notNull(),
  hostId: text("host_id").notNull(),
  title: text("title").notNull(),
  winnerCount: integer("winner_count").notNull(),
  endsAt: bigint("ends_at", { mode: "number" }).notNull(),
  rewardRoleId: text("reward_role_id"),
  status: text("status").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  endedAt: bigint("ended_at", { mode: "number" }),
  winnerIds: text("winner_ids"),
});

export const insertDiscordGiveawaySchema = createInsertSchema(discordGiveawaysTable);
export type InsertDiscordGiveaway = z.infer<typeof insertDiscordGiveawaySchema>;
export type DiscordGiveaway = typeof discordGiveawaysTable.$inferSelect;
