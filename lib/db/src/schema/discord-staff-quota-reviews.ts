import { bigint, boolean, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discordStaffQuotaReviewsTable = pgTable(
  "discord_staff_quota_reviews",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    periodStart: bigint("period_start", { mode: "number" }).notNull(),
    periodEnd: bigint("period_end", { mode: "number" }).notNull(),
    messageCount: integer("message_count").notNull(),
    passed: boolean("passed").notNull(),
    notificationMessageId: text("notification_message_id"),
    notificationClaimedAt: bigint("notification_claimed_at", { mode: "number" }),
    warningId: text("warning_id"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.guildId, table.userId, table.periodStart] })],
);

export const insertDiscordStaffQuotaReviewSchema = createInsertSchema(discordStaffQuotaReviewsTable);
export type InsertDiscordStaffQuotaReview = z.infer<typeof insertDiscordStaffQuotaReviewSchema>;
export type DiscordStaffQuotaReview = typeof discordStaffQuotaReviewsTable.$inferSelect;
