import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discordModerationMigrationsTable = pgTable("discord_moderation_migrations", {
  key: text("key").primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertDiscordModerationMigrationSchema = createInsertSchema(discordModerationMigrationsTable);
export type InsertDiscordModerationMigration = z.infer<typeof insertDiscordModerationMigrationSchema>;
export type DiscordModerationMigration = typeof discordModerationMigrationsTable.$inferSelect;
