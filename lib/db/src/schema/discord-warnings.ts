import { bigint, pgTable, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discordWarningsTable = pgTable("discord_warnings", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  moderatorId: text("moderator_id").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const insertDiscordWarningSchema = createInsertSchema(discordWarningsTable);
export type InsertDiscordWarning = z.infer<typeof insertDiscordWarningSchema>;
export type DiscordWarning = typeof discordWarningsTable.$inferSelect;
