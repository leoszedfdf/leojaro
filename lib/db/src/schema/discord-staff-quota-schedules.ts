import { bigint, pgTable, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discordStaffQuotaSchedulesTable = pgTable("discord_staff_quota_schedules", {
  guildId: text("guild_id").primaryKey(),
  periodStart: bigint("period_start", { mode: "number" }).notNull(),
  nextReviewAt: bigint("next_review_at", { mode: "number" }).notNull(),
  initialAnnouncementSentAt: bigint("initial_announcement_sent_at", { mode: "number" }),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const insertDiscordStaffQuotaScheduleSchema = createInsertSchema(discordStaffQuotaSchedulesTable);
export type InsertDiscordStaffQuotaSchedule = z.infer<typeof insertDiscordStaffQuotaScheduleSchema>;
export type DiscordStaffQuotaSchedule = typeof discordStaffQuotaSchedulesTable.$inferSelect;
