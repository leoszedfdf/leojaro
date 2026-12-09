import { bigint, pgTable, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discordAppealsTable = pgTable("discord_appeals", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  action: text("action").notNull(),
  warningId: text("warning_id"),
  reason: text("reason").notNull(),
  appealReason: text("appeal_reason"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  status: text("status").notNull(),
  requestMessageId: text("request_message_id"),
});

export const insertDiscordAppealSchema = createInsertSchema(discordAppealsTable);
export type InsertDiscordAppeal = z.infer<typeof insertDiscordAppealSchema>;
export type DiscordAppeal = typeof discordAppealsTable.$inferSelect;
