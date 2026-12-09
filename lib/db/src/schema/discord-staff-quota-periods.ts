import { bigint, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discordStaffQuotaPeriodsTable = pgTable(
  "discord_staff_quota_periods",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    periodStart: bigint("period_start", { mode: "number" }).notNull(),
    nextReviewAt: bigint("next_review_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.guildId, table.userId] })],
);

export const insertDiscordStaffQuotaPeriodSchema = createInsertSchema(discordStaffQuotaPeriodsTable);
export type InsertDiscordStaffQuotaPeriod = z.infer<typeof insertDiscordStaffQuotaPeriodSchema>;
export type DiscordStaffQuotaPeriod = typeof discordStaffQuotaPeriodsTable.$inferSelect;
