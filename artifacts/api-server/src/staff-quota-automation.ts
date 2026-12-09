import {
  db,
  discordStaffQuotaPeriodsTable,
  discordStaffQuotaReviewsTable,
  discordStaffQuotaSchedulesTable,
} from "@workspace/db";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import { Client, Events, Guild, GuildMember } from "discord.js";
import { logger } from "./lib/logger";

export const STAFF_TEAM_ROLE_ID = "1536065272681865226";
export const STAFF_QUOTA_EXEMPT_ROLE_ID = "1577348596028932279";
export const STAFF_QUOTA_LIMIT = 220;
export const STAFF_QUOTA_PERIOD_MS = 10 * 24 * 60 * 60 * 1000;
export const STAFF_QUOTA_WARNING_PREFIX = "staff-quota-warning:";

export const STAFF_QUOTA_CHANNEL_ID = "1574074503435128852";
const STAFF_QUOTA_REVIEW_CLAIM_TTL_MS = 5 * 60 * 1000;

type StaffQuotaSchedule = typeof discordStaffQuotaSchedulesTable.$inferSelect;
type StaffQuotaReview = typeof discordStaffQuotaReviewsTable.$inferSelect;
type QuotaWindow = { periodStart: number; periodEnd: number };

type StaffQuotaAutomationOptions = {
  messageCounts: (
    guildId: string,
    windows: Map<string, QuotaWindow>,
  ) => Promise<Map<string, number>>;
  sendReview: (guild: Guild, target: GuildMember, review: StaffQuotaReview) => Promise<void>;
};

const staffQuotaInProgress = new Set<string>();
const staffQuotaSeeded = new Set<string>();

function isQuotaEligible(member: Pick<GuildMember, "roles">): boolean {
  return (
    member.roles.cache.has(STAFF_TEAM_ROLE_ID) &&
    !member.roles.cache.has(STAFF_QUOTA_EXEMPT_ROLE_ID)
  );
}

function startOfToday(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

function quotaDate(timestamp: number): string {
  return `<t:${Math.floor(timestamp / 1000)}:D>`;
}

async function ensureStaffQuotaSchedule(guildId: string): Promise<StaffQuotaSchedule> {
  const periodStart = startOfToday();
  await db
    .insert(discordStaffQuotaSchedulesTable)
    .values({
      guildId,
      periodStart,
      nextReviewAt: periodStart + STAFF_QUOTA_PERIOD_MS,
      initialAnnouncementSentAt: null,
      updatedAt: Date.now(),
    })
    .onConflictDoNothing();
  const [schedule] = await db
    .select()
    .from(discordStaffQuotaSchedulesTable)
    .where(eq(discordStaffQuotaSchedulesTable.guildId, guildId))
    .limit(1);
  if (!schedule) throw new Error(`Staff quota schedule missing for guild ${guildId}`);
  return schedule;
}

export async function ensureStaffQuotaPeriod(
  guildId: string,
  userId: string,
  periodStart = startOfToday(),
): Promise<typeof discordStaffQuotaPeriodsTable.$inferSelect> {
  const normalizedStart = Date.UTC(
    new Date(periodStart).getUTCFullYear(),
    new Date(periodStart).getUTCMonth(),
    new Date(periodStart).getUTCDate(),
  );
  await db
    .insert(discordStaffQuotaPeriodsTable)
    .values({
      guildId,
      userId,
      periodStart: normalizedStart,
      nextReviewAt: normalizedStart + STAFF_QUOTA_PERIOD_MS,
      updatedAt: Date.now(),
    })
    .onConflictDoNothing();
  const [period] = await db
    .select()
    .from(discordStaffQuotaPeriodsTable)
    .where(
      and(
        eq(discordStaffQuotaPeriodsTable.guildId, guildId),
        eq(discordStaffQuotaPeriodsTable.userId, userId),
      ),
    )
    .limit(1);
  if (!period) throw new Error(`Staff quota period missing for member ${userId}`);
  return period;
}

async function resetStaffQuotaPeriod(guildId: string, userId: string): Promise<void> {
  const periodStart = startOfToday();
  await db
    .insert(discordStaffQuotaPeriodsTable)
    .values({
      guildId,
      userId,
      periodStart,
      nextReviewAt: periodStart + STAFF_QUOTA_PERIOD_MS,
      updatedAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: [discordStaffQuotaPeriodsTable.guildId, discordStaffQuotaPeriodsTable.userId],
      set: {
        periodStart,
        nextReviewAt: periodStart + STAFF_QUOTA_PERIOD_MS,
        updatedAt: Date.now(),
      },
    });
}

async function sendStartAnnouncement(guild: Guild, schedule: StaffQuotaSchedule): Promise<void> {
  if (schedule.initialAnnouncementSentAt) return;
  const now = Date.now();
  const [claimed] = await db
    .update(discordStaffQuotaSchedulesTable)
    .set({ initialAnnouncementSentAt: now, updatedAt: now })
    .where(
      and(
        eq(discordStaffQuotaSchedulesTable.guildId, guild.id),
        isNull(discordStaffQuotaSchedulesTable.initialAnnouncementSentAt),
      ),
    )
    .returning();
  if (!claimed) return;
  try {
    const channel = guild.channels.cache.get(STAFF_QUOTA_CHANNEL_ID)
      ?? (await guild.channels.fetch(STAFF_QUOTA_CHANNEL_ID));
    if (!channel?.isTextBased()) {
      throw new Error(`Staff quota channel ${STAFF_QUOTA_CHANNEL_ID} is unavailable`);
    }
    await channel.send({
      embeds: [
        {
          color: 0x5865f2,
          title: "Staff quota tracking has started",
          description: [
            "Staff Team members have a personal 10-day period to reach **220 messages**.",
            `The first period starts ${quotaDate(schedule.periodStart)}.`,
            `The first quota review is due ${quotaDate(schedule.nextReviewAt)}.`,
            "This is an announcement only; staff warnings are not available until the first period ends.",
          ].join("\n"),
          footer: { text: "Staff quota tracking" },
          timestamp: new Date().toISOString(),
        },
      ],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    await db
      .update(discordStaffQuotaSchedulesTable)
      .set({ initialAnnouncementSentAt: null, updatedAt: Date.now() })
      .where(eq(discordStaffQuotaSchedulesTable.guildId, guild.id));
    throw error;
  }
}

async function seedStaffQuotaPeriods(guild: Guild, schedule: StaffQuotaSchedule): Promise<void> {
  const members = await guild.members.fetch();
  const staff = [...members.values()].filter(isQuotaEligible);
  for (let offset = 0; offset < staff.length; offset += 250) {
    await db
      .insert(discordStaffQuotaPeriodsTable)
      .values(
        staff.slice(offset, offset + 250).map((member) => ({
          guildId: guild.id,
          userId: member.id,
          periodStart: schedule.periodStart,
          nextReviewAt: schedule.nextReviewAt,
          updatedAt: Date.now(),
        })),
      )
      .onConflictDoNothing();
  }
  logger.info({ guildId: guild.id, staffCount: staff.length }, "Seeded staff quota periods");
}

async function processDueStaffQuotaPeriods(
  guild: Guild,
  options: StaffQuotaAutomationOptions,
): Promise<void> {
  const activeStaff = [...guild.members.cache.values()]
    .filter(isQuotaEligible)
    .sort((left, right) => left.user.username.localeCompare(right.user.username));
  const staffById = new Map(activeStaff.map((member) => [member.id, member]));
  const staffIds = [...staffById.keys()];
  if (staffIds.length === 0) return;

  const now = Date.now();
  const duePeriods = await db
    .select()
    .from(discordStaffQuotaPeriodsTable)
    .where(
      and(
        eq(discordStaffQuotaPeriodsTable.guildId, guild.id),
        lte(discordStaffQuotaPeriodsTable.nextReviewAt, now),
      ),
    );
  const reviewsToCreate = duePeriods.flatMap((period) => {
    if (!staffById.has(period.userId)) return [];
    const elapsedPeriods = Math.floor((now - period.periodStart) / STAFF_QUOTA_PERIOD_MS);
    if (elapsedPeriods < 1) return [];
    const periodStart = period.periodStart + (elapsedPeriods - 1) * STAFF_QUOTA_PERIOD_MS;
    const periodEnd = periodStart + STAFF_QUOTA_PERIOD_MS;
    return [{ period, periodStart, periodEnd }];
  });
  if (reviewsToCreate.length === 0) return;

  const counts = await options.messageCounts(
    guild.id,
    new Map(
      reviewsToCreate.map((item) => [
        item.period.userId,
        { periodStart: item.periodStart, periodEnd: item.periodEnd },
      ]),
    ),
  );

  for (const item of reviewsToCreate) {
    const userId = item.period.userId;
    const target = staffById.get(userId);
    if (!target) continue;
    const messageCount = counts.get(userId) ?? 0;
    const review: typeof discordStaffQuotaReviewsTable.$inferInsert = {
      guildId: guild.id,
      userId,
      periodStart: item.periodStart,
      periodEnd: item.periodEnd,
      messageCount,
      passed: messageCount >= STAFF_QUOTA_LIMIT,
      notificationMessageId: null,
      notificationClaimedAt: null,
      warningId: null,
      createdAt: now,
    };
    const created = await db.transaction(async (transaction) => {
      const [advanced] = await transaction
        .update(discordStaffQuotaPeriodsTable)
        .set({
          periodStart: item.periodEnd,
          nextReviewAt: item.periodEnd + STAFF_QUOTA_PERIOD_MS,
          updatedAt: now,
        })
        .where(
          and(
            eq(discordStaffQuotaPeriodsTable.guildId, guild.id),
            eq(discordStaffQuotaPeriodsTable.userId, userId),
            eq(discordStaffQuotaPeriodsTable.periodStart, item.period.periodStart),
            lte(discordStaffQuotaPeriodsTable.nextReviewAt, now),
          ),
        )
        .returning();
      if (!advanced) return false;
      const [inserted] = await transaction
        .insert(discordStaffQuotaReviewsTable)
        .values(review)
        .onConflictDoNothing()
        .returning({ userId: discordStaffQuotaReviewsTable.userId });
      return Boolean(inserted);
    });
    if (!created) continue;

    const [savedReview] = await db
      .select()
      .from(discordStaffQuotaReviewsTable)
      .where(
        and(
          eq(discordStaffQuotaReviewsTable.guildId, guild.id),
          eq(discordStaffQuotaReviewsTable.userId, userId),
          eq(discordStaffQuotaReviewsTable.periodStart, item.periodStart),
        ),
      )
      .limit(1);
    if (savedReview) await options.sendReview(guild, target, savedReview);
  }
}

async function retryPendingStaffQuotaReviews(
  guild: Guild,
  options: StaffQuotaAutomationOptions,
): Promise<void> {
  const pending = await db
    .select()
    .from(discordStaffQuotaReviewsTable)
    .where(
      and(
        eq(discordStaffQuotaReviewsTable.guildId, guild.id),
        isNull(discordStaffQuotaReviewsTable.notificationMessageId),
      ),
    );
  for (const review of pending) {
    const target = await guild.members.fetch(review.userId).catch(() => null);
    if (!target || !isQuotaEligible(target)) continue;
    await options.sendReview(guild, target, review);
  }
}

async function runStaffQuotaAutomation(
  client: Client,
  options: StaffQuotaAutomationOptions,
): Promise<void> {
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.DISCORD_DEV_BOT_ENABLED !== "true"
  ) {
    return;
  }
  for (const guild of client.guilds.cache.values()) {
    if (!guild.roles.cache.has(STAFF_TEAM_ROLE_ID)) continue;
    if (staffQuotaInProgress.has(guild.id)) continue;
    staffQuotaInProgress.add(guild.id);
    try {
      const schedule = await ensureStaffQuotaSchedule(guild.id);
      if (!staffQuotaSeeded.has(guild.id)) {
        await seedStaffQuotaPeriods(guild, schedule);
        staffQuotaSeeded.add(guild.id);
      }
      if (!schedule.initialAnnouncementSentAt) {
        await sendStartAnnouncement(guild, schedule);
      }
      await retryPendingStaffQuotaReviews(guild, options);
      await processDueStaffQuotaPeriods(guild, options);
    } catch (error) {
      logger.error({ err: error, guildId: guild.id }, "Staff quota automation failed");
    } finally {
      staffQuotaInProgress.delete(guild.id);
    }
  }
}

export function startStaffQuotaAutomation(
  client: Client,
  options: StaffQuotaAutomationOptions,
): void {
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.DISCORD_DEV_BOT_ENABLED !== "true"
  ) {
    return;
  }
  client.on(Events.GuildMemberAdd, (member) => {
    if (!isQuotaEligible(member)) return;
    void resetStaffQuotaPeriod(member.guild.id, member.id).catch((error: unknown) => {
      logger.error(
        { err: error, guildId: member.guild.id, userId: member.id },
        "Could not create staff quota period",
      );
    });
  });
  client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
    if (isQuotaEligible(oldMember) || !isQuotaEligible(newMember)) return;
    void resetStaffQuotaPeriod(newMember.guild.id, newMember.id).catch((error: unknown) => {
      logger.error(
        { err: error, guildId: newMember.guild.id, userId: newMember.id },
        "Could not create staff quota period",
      );
    });
  });
  void runStaffQuotaAutomation(client, options);
  const quotaTimer = setInterval(() => {
    void runStaffQuotaAutomation(client, options);
  }, 60_000);
  quotaTimer.unref();
}
