import { bigint, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { discordGiveawaysTable } from "./discord-giveaways";

export const discordGiveawayEntriesTable = pgTable(
  "discord_giveaway_entries",
  {
    giveawayId: text("giveaway_id")
      .notNull()
      .references(() => discordGiveawaysTable.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    joinedAt: bigint("joined_at", { mode: "number" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.giveawayId, table.userId] })],
);

export const insertDiscordGiveawayEntrySchema = createInsertSchema(discordGiveawayEntriesTable);
export type InsertDiscordGiveawayEntry = z.infer<typeof insertDiscordGiveawayEntrySchema>;
export type DiscordGiveawayEntry = typeof discordGiveawayEntriesTable.$inferSelect;
