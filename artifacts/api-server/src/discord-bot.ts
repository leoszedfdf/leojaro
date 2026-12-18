import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomInt } from "node:crypto";
import path from "node:path";
import {
  db,
  discordAppealsTable,
  discordGiveawayEntriesTable,
  discordGiveawaysTable,
  discordMessageStatsTable,
  discordModerationMigrationsTable,
  discordStaffQuotaReviewsTable,
  discordWarningsTable,
} from "@workspace/db";
import {
  countMessageStats,
  createSerializedMessageStatsWriter,
  importLegacyMessageStatsRecords,
  LEGACY_MESSAGE_STATS_IMPORT_KEY,
  type MessageStatsRecord,
} from "./discord-message-stats";
import {
  ActionRowBuilder,
  ActivityType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  Guild,
  GuildMember,
  Message,
  PermissionFlagsBits,
  Role,
  User,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Interaction,
  type ModalSubmitInteraction,
} from "discord.js";
import { and, count, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import {
  ensureStaffQuotaPeriod,
  STAFF_QUOTA_CHANNEL_ID,
  STAFF_QUOTA_EXEMPT_ROLE_ID,
  STAFF_QUOTA_LIMIT,
  STAFF_QUOTA_WARNING_PREFIX,
  STAFF_TEAM_ROLE_ID,
  startStaffQuotaAutomation,
} from "./staff-quota-automation";
import { logger } from "./lib/logger";
import {
  WINTER_COLORS,
  winterEmbed,
  winterProgress,
  winterTitle,
} from "./discord-theme";

const PREFIX = "?";
const MAX_MUTE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_GIVEAWAY_MS = 30 * 24 * 60 * 60 * 1000;
const AFK_PREFIX = "[AFK] ";
const AFK_FILE = path.join(process.cwd(), ".data", "discord-afk.json");
const WARNINGS_FILE = path.join(process.cwd(), ".data", "discord-warnings.json");
const APPEALS_FILE = path.join(process.cwd(), ".data", "discord-appeals.json");
const MESSAGE_STATS_FILE = path.join(process.cwd(), ".data", "discord-message-stats.json");
const BAN_USAGE_FILE = path.join(process.cwd(), ".data", "discord-ban-usage.json");
const PROMOTION_SELECT_PREFIX = "promotion-select:";
const PROMOTION_CANCEL_PREFIX = "promotion-cancel:";
const WARNING_CATEGORY_PREFIX = "warning-category:";
const WARNING_DESCRIPTION_PREFIX = "warning-description:";
const WARNING_SUBMIT_PREFIX = "warning-submit:";
const WARNING_CANCEL_PREFIX = "warning-cancel:";
const WARNING_DELETE_PREFIX = "warning-delete:";
const WARNING_DELETE_SELECT_PREFIX = "warning-delete-select:";
const WARNING_DELETE_CANCEL_PREFIX = "warning-delete-cancel:";
const APPEAL_OPEN_PREFIX = "appeal-open:";
const APPEAL_RESEND_PREFIX = "appeal-resend:";
const APPEAL_MODAL_PREFIX = "appeal-modal:";
const STAFF_QUOTA_WARNING_MODAL_PREFIX = "staff-quota-warning-reason:";
const APPEAL_ACCEPT_PREFIX = "appeal-accept:";
const APPEAL_REJECT_PREFIX = "appeal-reject:";
const GIVEAWAY_JOIN_PREFIX = "giveaway-join:";
const COMMAND_LOG_CHANNEL_ID = "1532298525868687512";
const WARNING_LOG_CHANNEL_ID = "1565647800379768963";
const BAN_LOG_CHANNEL_ID = "1565648018152099901";
const APPEAL_REQUEST_CHANNEL_ID = "1551200887123345479";
const BAN_OWNER_ROLE_ID = "1523685493592686793";
const GIVEAWAY_HOST_ROLE_ID = "1566379114137526283";

const MODERATOR_ROLE_IDS = new Set([
  "1527978859033530398",
  "1527978977610829844",
  "1532302970233028628",
  "1528056386322436207",
  "1532303099417464972",
]);

const ADMINISTRATOR_ROLE_IDS = new Set([
  "1527978539209723944",
  "1527978662073208922",
  "1539536533596414002",
  "1527978762606743715",
  "1532303306121285813",
]);

const LEADER_ROLE_IDS = new Set([
  "1527979467706859530",
  "1527979539156697289",
  "1532408241848582356",
]);

const EXECUTIVE_ROLE_IDS = new Set([
  "1531593018597969993",
  "1532408323196850266",
  "1539352229243523102",
  "1539352544621498388",
  "1543602125437665300",
  "1539352627320455188",
  "1570140454471729212",
]);

const CO_OWNER_ROLE_IDS = new Set(["1550178470787817643"]);
const PROMOTE_ROLE_IDS = new Set([
  ...LEADER_ROLE_IDS,
  ...EXECUTIVE_ROLE_IDS,
  ...CO_OWNER_ROLE_IDS,
]);
const BAN_ROLE_IDS = new Set([...PROMOTE_ROLE_IDS, BAN_OWNER_ROLE_ID]);
const PROMOTION_TARGET_ROLE_IDS = new Set([
  ...MODERATOR_ROLE_IDS,
  ...ADMINISTRATOR_ROLE_IDS,
  ...LEADER_ROLE_IDS,
]);

type AfkRecord = {
  guildId: string;
  userId: string;
  originalNickname: string | null;
  reason: string;
  since: number;
};

type AfkStore = Record<string, AfkRecord>;

type PendingPromotion = {
  guildId: string;
  requesterId: string;
  targetId: string;
  reason: string;
  action: "promote" | "demote";
  expiresAt: number;
};

type WarningCategory = "server" | "verbal" | "staff" | "mild" | "medium" | "high";

type WarningRecord = {
  id: string;
  guildId: string;
  userId: string;
  moderatorId: string;
  category: WarningCategory;
  description: string;
  createdAt: number;
};

type WarningStore = Record<string, WarningRecord[]>;

type AppealAction = "warning" | "mute" | "ban";
type AppealStatus = "pending" | "accepted" | "rejected";

type AppealRecord = {
  id: string;
  guildId: string;
  userId: string;
  action: AppealAction;
  warningId?: string;
  reason: string;
  appealReason?: string;
  createdAt: number;
  status: AppealStatus;
  requestMessageId?: string;
};

type AppealStore = Record<string, AppealRecord>;
type AppealDeliveryResult =
  | { status: "sent"; appealId: string }
  | { status: "dm_failed"; appealId: string }
  | { status: "record_failed" };

type MessageStatsStore = Record<string, MessageStatsRecord>;
type BanUsageStore = Record<string, number[]>;

type PendingWarning = {
  guildId: string;
  requesterId: string;
  targetId: string;
  category?: WarningCategory;
  description: string;
  expiresAt: number;
};

type GiveawayRecord = typeof discordGiveawaysTable.$inferSelect;
type StaffQuotaReview = typeof discordStaffQuotaReviewsTable.$inferSelect;

type StaffQuotaSnapshot =
  | { exempt: true }
  | {
      exempt: false;
      periodStart: number;
      periodEnd: number;
      messageCount: number;
      passed: boolean;
    };

const afkRecords: AfkStore = {};
const pendingPromotions = new Map<string, PendingPromotion>();
const warningRecords: WarningStore = {};
const appealRecords: AppealStore = {};
const messageStats: MessageStatsStore = {};
const banUsage: BanUsageStore = {};
const pendingWarnings = new Map<string, PendingWarning>();
const giveawaysInProgress = new Set<string>();
let afkWriteQueue: Promise<void> = Promise.resolve();
let banUsageWriteQueue: Promise<void> = Promise.resolve();

const slashCommands = [
  {
    name: "mute",
    description: "Timeout a member for up to 7 days.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member to mute.",
        required: true,
      },
      {
        type: 3,
        name: "time",
        description: "Duration, for example 30m, 2h, or 7d.",
        required: true,
      },
      {
        type: 3,
        name: "reason",
        description: "The reason for the mute.",
        required: true,
      },
    ],
  },
  {
    name: "afk",
    description: "Set your AFK status and add it to your nickname.",
    options: [
      {
        type: 3,
        name: "reason",
        description: "Why you are AFK.",
        required: true,
      },
    ],
  },
  {
    name: "8ball",
    description: "Ask the magic 8-ball a question.",
    options: [
      {
        type: 3,
        name: "question",
        description: "Your question.",
        required: true,
      },
    ],
  },
  {
    name: "promote",
    description: "Choose a new role for a member.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member to promote.",
        required: true,
      },
      {
        type: 3,
        name: "reason",
        description: "The reason for the promotion.",
        required: true,
      },
    ],
  },
  {
    name: "demote",
     description: "Choose a lower role to replace the member's current role.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member to demote.",
        required: true,
      },
      {
        type: 3,
        name: "reason",
        description: "The reason for the demotion.",
        required: false,
      },
    ],
  },
  {
    name: "whois",
    description: "Show information about a server member.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member to inspect.",
        required: true,
      },
    ],
  },
  {
    name: "messages",
    description: "Count every message sent by a server member.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member whose messages should be counted.",
        required: true,
      },
    ],
  },
  {
    name: "quota-check",
    description: "Check a staff member's current 10-day message quota.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The staff member whose quota should be checked.",
        required: true,
      },
    ],
  },
  {
    name: "roles",
    description: "Show every role on this server.",
  },
  {
    name: "serverinfo",
    description: "Show basic information about this server.",
  },
  {
    name: "membercount",
    description: "Show the number of members in this community.",
  },
  {
    name: "announce",
    description: "Post an announcement in a selected channel.",
    options: [
      {
        type: 7,
        name: "channel",
        description: "The text channel where the announcement should be posted.",
        required: true,
        channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
      },
      {
        type: 3,
        name: "text",
        description: "The announcement text.",
        required: true,
        max_length: 2000,
      },
    ],
  },
  {
    name: "giveaway",
    description: "Create a community giveaway with a timed drawing.",
    options: [
      {
        type: 7,
        name: "channel",
        description: "Where the giveaway will be posted.",
        required: true,
        channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
      },
      {
        type: 4,
        name: "winners",
        description: "How many winners to draw (1–20).",
        required: true,
        min_value: 1,
        max_value: 20,
      },
      {
        type: 3,
        name: "duration",
        description: "How long it runs, for example 30m, 2h, or 3d.",
        required: true,
        max_length: 20,
      },
      {
        type: 3,
        name: "title",
        description: "The giveaway title or prize.",
        required: true,
        max_length: 100,
      },
      {
        type: 8,
        name: "winner_role",
        description: "Optional role to award to every winner.",
        required: false,
      },
    ],
  },
  {
    name: "warn",
    description: "Add a categorized warning to a server member.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member to warn.",
        required: true,
      },
      {
        type: 3,
        name: "description",
        description: "What happened, for example disrespect.",
        required: false,
      },
    ],
  },
  {
    name: "warnings",
    description: "Show a member's warning history.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member whose warnings should be shown.",
        required: true,
      },
    ],
  },
  {
    name: "ban",
    description: "Ban a member and send them an appeal button.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member to ban.",
        required: true,
      },
      {
        type: 3,
        name: "reason",
        description: "The reason for the ban.",
        required: true,
      },
    ],
  },
  {
    name: "unban",
    description: "Unban a player by ID or full username.",
    options: [
      {
        type: 3,
        name: "user",
        description: "The player's ID or full username.",
        required: true,
      },
      {
        type: 3,
        name: "reason",
        description: "The reason for the unban.",
        required: true,
      },
    ],
  },
  {
    name: "unmute",
    description: "Remove a timeout from a server member.",
    options: [
      {
        type: 6,
        name: "user",
        description: "The member to unmute.",
        required: true,
      },
      {
        type: 3,
        name: "reason",
        description: "The reason for the unmute.",
        required: true,
      },
    ],
  },
];

function afkKey(guildId: string, userId: string): string {
  return `${guildId}:${userId}`;
}

async function loadAfkRecords(): Promise<void> {
  try {
    const contents = await readFile(AFK_FILE, "utf8");
    const parsed: unknown = JSON.parse(contents);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      Object.assign(afkRecords, parsed);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      logger.warn({ err: error }, "Could not load Discord AFK records");
    }
  }
}

const LEGACY_MODERATION_IMPORT_KEY = "discord-moderation-json-v1";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isWarningCategory(value: unknown): value is WarningCategory {
  return ["server", "verbal", "staff", "mild", "medium", "high"].includes(String(value));
}

function isWarningRecord(value: unknown): value is WarningRecord {
  return (
    isPlainObject(value) &&
    typeof value.id === "string" &&
    typeof value.guildId === "string" &&
    typeof value.userId === "string" &&
    typeof value.moderatorId === "string" &&
    isWarningCategory(value.category) &&
    typeof value.description === "string" &&
    typeof value.createdAt === "number" &&
    Number.isFinite(value.createdAt)
  );
}

function isAppealAction(value: unknown): value is AppealAction {
  return value === "warning" || value === "mute" || value === "ban";
}

function isAppealStatus(value: unknown): value is AppealStatus {
  return value === "pending" || value === "accepted" || value === "rejected";
}

function isAppealRecord(value: unknown): value is AppealRecord {
  return (
    isPlainObject(value) &&
    typeof value.id === "string" &&
    typeof value.guildId === "string" &&
    typeof value.userId === "string" &&
    isAppealAction(value.action) &&
    (value.warningId === undefined || typeof value.warningId === "string") &&
    typeof value.reason === "string" &&
    (value.appealReason === undefined || typeof value.appealReason === "string") &&
    typeof value.createdAt === "number" &&
    Number.isFinite(value.createdAt) &&
    isAppealStatus(value.status) &&
    (value.requestMessageId === undefined || typeof value.requestMessageId === "string")
  );
}

async function readLegacyJson(file: string): Promise<unknown | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function legacyWarningsFrom(value: unknown): WarningRecord[] {
  if (!isPlainObject(value)) return [];
  return Object.values(value).flatMap((records) =>
    Array.isArray(records) ? records.filter(isWarningRecord) : [],
  );
}

function legacyAppealsFrom(value: unknown): AppealRecord[] {
  if (!isPlainObject(value)) return [];
  return Object.values(value).filter(isAppealRecord);
}

function warningDatabaseValues(record: WarningRecord) {
  return {
    id: record.id,
    guildId: record.guildId,
    userId: record.userId,
    moderatorId: record.moderatorId,
    category: record.category,
    description: record.description,
    createdAt: record.createdAt,
  };
}

function appealDatabaseValues(record: AppealRecord) {
  return {
    id: record.id,
    guildId: record.guildId,
    userId: record.userId,
    action: record.action,
    warningId: record.warningId ?? null,
    reason: record.reason,
    appealReason: record.appealReason ?? null,
    createdAt: record.createdAt,
    status: record.status,
    requestMessageId: record.requestMessageId ?? null,
  };
}

async function importLegacyModerationRecords(): Promise<void> {
  let legacyWarnings: WarningRecord[] = [];
  let legacyAppeals: AppealRecord[] = [];
  try {
    legacyWarnings = legacyWarningsFrom(await readLegacyJson(WARNINGS_FILE));
  } catch (error) {
    logger.warn({ err: error }, "Could not read legacy Discord warning records");
  }
  try {
    legacyAppeals = legacyAppealsFrom(await readLegacyJson(APPEALS_FILE));
  } catch (error) {
    logger.warn({ err: error }, "Could not read legacy Discord appeal records");
  }

  await db.transaction(async (transaction) => {
    const [migration] = await transaction
      .select({ key: discordModerationMigrationsTable.key })
      .from(discordModerationMigrationsTable)
      .where(eq(discordModerationMigrationsTable.key, LEGACY_MODERATION_IMPORT_KEY))
      .limit(1);
    if (migration) return;

    if (legacyWarnings.length > 0) {
      await transaction
        .insert(discordWarningsTable)
        .values(legacyWarnings.map(warningDatabaseValues))
        .onConflictDoNothing();
    }
    if (legacyAppeals.length > 0) {
      await transaction
        .insert(discordAppealsTable)
        .values(legacyAppeals.map(appealDatabaseValues))
        .onConflictDoNothing();
    }
    await transaction
      .insert(discordModerationMigrationsTable)
      .values({ key: LEGACY_MODERATION_IMPORT_KEY })
      .onConflictDoNothing();
    logger.info(
      { warningCount: legacyWarnings.length, appealCount: legacyAppeals.length },
      "Imported legacy Discord moderation records",
    );
  });
}

async function importLegacyMessageStats(): Promise<void> {
  const userCount = await db.transaction((transaction) =>
    importLegacyMessageStatsRecords(Object.values(messageStats), {
      isImported: async () => {
        const [migration] = await transaction
          .select({ key: discordModerationMigrationsTable.key })
          .from(discordModerationMigrationsTable)
          .where(
            eq(
              discordModerationMigrationsTable.key,
              LEGACY_MESSAGE_STATS_IMPORT_KEY,
            ),
          )
          .limit(1);
        return Boolean(migration);
      },
      insertBatch: async (batch) => {
        await transaction
          .insert(discordMessageStatsTable)
          .values(batch)
          .onConflictDoNothing();
      },
      markImported: async () => {
        await transaction
          .insert(discordModerationMigrationsTable)
          .values({ key: LEGACY_MESSAGE_STATS_IMPORT_KEY })
          .onConflictDoNothing();
      },
    }),
  );
  if (userCount !== null) {
    logger.info({ userCount }, "Imported legacy Discord message statistics");
  }
}

async function loadModerationRecords(): Promise<void> {
  await importLegacyModerationRecords();
  const [storedWarnings, storedAppeals] = await Promise.all([
    db.select().from(discordWarningsTable),
    db.select().from(discordAppealsTable),
  ]);

  for (const row of storedWarnings) {
    if (!isWarningCategory(row.category)) {
      logger.warn({ warningId: row.id }, "Skipping Discord warning with an unknown category");
      continue;
    }
    const record: WarningRecord = {
      id: row.id,
      guildId: row.guildId,
      userId: row.userId,
      moderatorId: row.moderatorId,
      category: row.category,
      description: row.description,
      createdAt: Number(row.createdAt),
    };
    const key = warningKey(record.guildId, record.userId);
    warningRecords[key] ??= [];
    warningRecords[key].push(record);
  }
  for (const records of Object.values(warningRecords)) {
    records.sort((a, b) => a.createdAt - b.createdAt);
  }

  for (const row of storedAppeals) {
    if (!isAppealAction(row.action) || !isAppealStatus(row.status)) {
      logger.warn({ appealId: row.id }, "Skipping Discord appeal with an unknown status or action");
      continue;
    }
    appealRecords[row.id] = {
      id: row.id,
      guildId: row.guildId,
      userId: row.userId,
      action: row.action,
      warningId: row.warningId ?? undefined,
      reason: row.reason,
      appealReason: row.appealReason ?? undefined,
      createdAt: Number(row.createdAt),
      status: row.status,
      requestMessageId: row.requestMessageId ?? undefined,
    };
  }

  const files: Array<{ file: string; target: Record<string, unknown>; label: string }> = [
    { file: MESSAGE_STATS_FILE, target: messageStats, label: "message statistics" },
    { file: BAN_USAGE_FILE, target: banUsage, label: "ban usage" },
  ];
  for (const { file, target, label } of files) {
    try {
      const contents = await readFile(file, "utf8");
      const parsed: unknown = JSON.parse(contents);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        Object.assign(target, parsed);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        logger.warn({ err: error, file }, `Could not load Discord ${label}`);
      }
    }
  }
  await importLegacyMessageStats();
}

function persistAfkRecords(): Promise<void> {
  afkWriteQueue = afkWriteQueue
    .catch(() => undefined)
    .then(async () => {
      await mkdir(path.dirname(AFK_FILE), { recursive: true });
      await writeFile(AFK_FILE, JSON.stringify(afkRecords, null, 2), "utf8");
    })
    .catch((error: unknown) => {
      logger.error({ err: error }, "Could not save Discord AFK records");
    });
  return afkWriteQueue;
}

async function persistWarningRecord(record: WarningRecord): Promise<void> {
  const values = warningDatabaseValues(record);
  await db
    .insert(discordWarningsTable)
    .values(values)
    .onConflictDoUpdate({ target: discordWarningsTable.id, set: values });
}

async function deleteWarningRecord(warningId: string): Promise<void> {
  await db.delete(discordWarningsTable).where(eq(discordWarningsTable.id, warningId));
}

async function persistAppealRecord(record: AppealRecord): Promise<void> {
  const values = appealDatabaseValues(record);
  await db
    .insert(discordAppealsTable)
    .values(values)
    .onConflictDoUpdate({ target: discordAppealsTable.id, set: values });
}

const messageStatsWriter = createSerializedMessageStatsWriter(
  async ({ guildId, userId, day, updatedAt }) => {
    await db
      .insert(discordMessageStatsTable)
      .values({
        guildId,
        userId,
        total: 1,
        daily: { [day]: 1 },
        historyIndexed: false,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: [
          discordMessageStatsTable.guildId,
          discordMessageStatsTable.userId,
        ],
        set: {
          total: sql`${discordMessageStatsTable.total} + 1`,
          daily: sql`jsonb_set(
            COALESCE(${discordMessageStatsTable.daily}, '{}'::jsonb),
            ARRAY[${day}],
            to_jsonb(COALESCE((${discordMessageStatsTable.daily} ->> ${day})::bigint, 0) + 1),
            true
          )`,
          updatedAt,
        },
      });
  },
  (error, guildId, userId) => {
    logger.error(
      { err: error, guildId, userId },
      "Could not update Discord message statistics",
    );
  },
);

function persistBanUsage(): Promise<void> {
  banUsageWriteQueue = banUsageWriteQueue
    .catch(() => undefined)
    .then(async () => {
      await mkdir(path.dirname(BAN_USAGE_FILE), { recursive: true });
      await writeFile(BAN_USAGE_FILE, JSON.stringify(banUsage, null, 2), "utf8");
    })
    .catch((error: unknown) => {
      logger.error({ err: error }, "Could not save Discord ban usage");
    });
  return banUsageWriteQueue;
}

function hasAnyRole(member: GuildMember, roleIds: Set<string>): boolean {
  return member.roles.cache.some((role) => roleIds.has(role.id));
}

function canModerate(member: GuildMember): boolean {
  return (
    member.guild.ownerId === member.id ||
    hasAnyRole(member, MODERATOR_ROLE_IDS) ||
    hasAnyRole(member, ADMINISTRATOR_ROLE_IDS) ||
    hasAnyRole(member, LEADER_ROLE_IDS) ||
    hasAnyRole(member, EXECUTIVE_ROLE_IDS) ||
    hasAnyRole(member, CO_OWNER_ROLE_IDS)
  );
}

function canPromote(member: GuildMember): boolean {
  return member.guild.ownerId === member.id || hasAnyRole(member, PROMOTE_ROLE_IDS);
}

function canAdministrate(member: GuildMember): boolean {
  return (
    member.guild.ownerId === member.id ||
    hasAnyRole(member, ADMINISTRATOR_ROLE_IDS) ||
    hasAnyRole(member, PROMOTE_ROLE_IDS)
  );
}

function canBan(member: GuildMember): boolean {
  return member.guild.ownerId === member.id || hasAnyRole(member, BAN_ROLE_IDS);
}

function isBanOwner(member: GuildMember): boolean {
  return member.roles.cache.has(BAN_OWNER_ROLE_ID);
}

function parseDuration(input: string): number | null {
  const match = input.trim().toLowerCase().match(/^(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|week|weeks)$/);
  if (!match) {
    return null;
  }

  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier =
    unit.startsWith("s")
      ? 1000
      : unit.startsWith("m")
        ? 60 * 1000
        : unit.startsWith("h")
          ? 60 * 60 * 1000
          : unit.startsWith("d")
            ? 24 * 60 * 60 * 1000
            : 7 * 24 * 60 * 60 * 1000;
  const duration = amount * multiplier;

  if (!Number.isSafeInteger(duration) || duration <= 0 || duration > MAX_MUTE_MS) {
    return null;
  }
  return duration;
}

function parseGiveawayDuration(input: string): number | null {
  const match = input
    .trim()
    .toLowerCase()
    .match(/^(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/);
  if (!match) return null;

  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier = unit.startsWith("m")
    ? 60 * 1000
    : unit.startsWith("h")
      ? 60 * 60 * 1000
      : 24 * 60 * 60 * 1000;
  const duration = amount * multiplier;
  return Number.isSafeInteger(duration) && duration >= 60 * 1000 && duration <= MAX_GIVEAWAY_MS
    ? duration
    : null;
}

function formatDuration(durationMs: number): string {
  const days = Math.floor(durationMs / (24 * 60 * 60 * 1000));
  const hours = Math.floor((durationMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const minutes = Math.floor((durationMs % (60 * 60 * 1000)) / (60 * 1000));
  const seconds = Math.floor((durationMs % (60 * 1000)) / 1000);
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (seconds || parts.length === 0) parts.push(`${seconds}s`);
  return parts.join(" ");
}

function giveawayEmbed(
  giveaway: GiveawayRecord,
  participantCount: number,
  winnerIds?: string[],
  roleGrantFailures: string[] = [],
): EmbedBuilder {
  const ended = giveaway.status === "ended";
  const endUnix = Math.floor((giveaway.endedAt ?? giveaway.endsAt) / 1000);
  const resultText =
    winnerIds === undefined
      ? "Click the button below to enter. The winners will be selected automatically when the timer ends."
      : winnerIds.length > 0
        ? winnerIds.map((userId, index) => `**${index + 1}.** <@${userId}>`).join("\n")
        : "No one entered this giveaway, so there are no winners.";

  return winterEmbed(ended ? WINTER_COLORS.gold : WINTER_COLORS.deepPine)
    .setAuthor({ name: ended ? "❄️ WINTER GIVEAWAY • RESULTS" : "🎄 LEO MODERATION • WINTER EVENT" })
    .setTitle(winterTitle(ended ? "🏆" : "🎁", giveaway.title))
    .setDescription(resultText.slice(0, 4096))
    .addFields(
      { name: "🏆 Winners", value: `${giveaway.winnerCount}`, inline: true },
      { name: "👥 Participants", value: participantCount.toLocaleString("en-US"), inline: true },
      {
        name: ended ? "✅ Draw complete" : "⏳ Ends",
        value: ended
          ? `<t:${endUnix}:f>`
          : `<t:${Math.floor(giveaway.endsAt / 1000)}:R>\n<t:${Math.floor(giveaway.endsAt / 1000)}:f>`,
        inline: true,
      },
      {
        name: "🎁 Winner role",
        value: giveaway.rewardRoleId ? `<@&${giveaway.rewardRoleId}>` : "No role reward",
        inline: true,
      },
      { name: "🎩 Hosted by", value: `<@${giveaway.hostId}>`, inline: true },
      ...(roleGrantFailures.length > 0
        ? [{
            name: "⚠️ Role assignment issue",
            value: roleGrantFailures.map((id) => `<@${id}>`).join(", ").slice(0, 1024),
            inline: false,
          }]
        : []),
    )
    .setFooter({ text: ended ? "❄️ WINTER GIVEAWAY • DRAW COMPLETE" : "❄️ WINTER GIVEAWAY • JOIN BELOW" })
    .setTimestamp(giveaway.createdAt);
}

function giveawayJoinButton(giveawayId: string, disabled = false): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${GIVEAWAY_JOIN_PREFIX}${giveawayId}`)
      .setLabel(disabled ? "Giveaway ended" : "Join the giveaway")
      .setEmoji("🎉")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
  );
}

async function giveawayParticipantCount(giveawayId: string): Promise<number> {
  const [result] = await db
    .select({ participantCount: count() })
    .from(discordGiveawayEntriesTable)
    .where(eq(discordGiveawayEntriesTable.giveawayId, giveawayId));
  return Number(result?.participantCount ?? 0);
}

function parseGiveawayWinners(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function chooseGiveawayWinners(entrants: string[], winnerCount: number): string[] {
  const pool = [...entrants];
  const selectedCount = Math.min(pool.length, winnerCount);
  for (let index = 0; index < selectedCount; index += 1) {
    const swapIndex = index + randomInt(pool.length - index);
    [pool[index], pool[swapIndex]] = [pool[swapIndex]!, pool[index]!];
  }
  return pool.slice(0, selectedCount);
}

async function finalizeGiveaway(giveaway: GiveawayRecord, client: Client): Promise<void> {
  if (giveawaysInProgress.has(giveaway.id)) return;
  giveawaysInProgress.add(giveaway.id);
  try {
    let current = giveaway;
    if (current.status === "active") {
      const [claimed] = await db
        .update(discordGiveawaysTable)
        .set({ status: "ending" })
        .where(
          and(
            eq(discordGiveawaysTable.id, current.id),
            eq(discordGiveawaysTable.status, "active"),
            lte(discordGiveawaysTable.endsAt, Date.now()),
          ),
        )
        .returning();
      if (!claimed) return;
      current = claimed;
    }
    if (current.status !== "ending") return;

    let winnerIds = parseGiveawayWinners(current.winnerIds);
    if (winnerIds === null) {
      const entrants = await db
        .select({ userId: discordGiveawayEntriesTable.userId })
        .from(discordGiveawayEntriesTable)
        .where(eq(discordGiveawayEntriesTable.giveawayId, current.id));
      winnerIds = chooseGiveawayWinners(
        entrants.map((entry) => entry.userId),
        current.winnerCount,
      );
      await db
        .update(discordGiveawaysTable)
        .set({ winnerIds: JSON.stringify(winnerIds) })
        .where(eq(discordGiveawaysTable.id, current.id));
    }

    const guild = await client.guilds.fetch(current.guildId);
    const roleGrantFailures: string[] = [];
    if (current.rewardRoleId && winnerIds.length > 0) {
      const rewardRole = await guild.roles.fetch(current.rewardRoleId).catch(() => null);
      const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
      if (
        !rewardRole ||
        rewardRole.managed ||
        !botMember ||
        !botMember.permissions.has(PermissionFlagsBits.ManageRoles) ||
        rewardRole.position >= botMember.roles.highest.position
      ) {
        roleGrantFailures.push(...winnerIds);
      } else {
        for (const userId of winnerIds) {
          try {
            const member = await guild.members.fetch(userId);
            if (!member.roles.cache.has(rewardRole.id)) {
              await member.roles.add(rewardRole, `Winner of giveaway ${current.title}`);
            }
          } catch (error) {
            logger.warn(
              { err: error, giveawayId: current.id, userId },
              "Could not award giveaway winner role",
            );
            roleGrantFailures.push(userId);
          }
        }
      }
    }

    const channel = await guild.channels.fetch(current.channelId);
    if (channel?.isTextBased() && "messages" in channel) {
      const message = await channel.messages.fetch(current.messageId);
      const participantCount = await giveawayParticipantCount(current.id);
      const endedAt = Date.now();
      const endedGiveaway: GiveawayRecord = { ...current, status: "ended", endedAt };
      await message.edit({
        embeds: [giveawayEmbed(endedGiveaway, participantCount, winnerIds, roleGrantFailures)],
        components: [giveawayJoinButton(current.id, true)],
        allowedMentions: { parse: [] },
      });
      await db
        .update(discordGiveawaysTable)
        .set({ status: "ended", endedAt })
        .where(eq(discordGiveawaysTable.id, current.id));
    } else {
      throw new Error(`Giveaway channel ${current.channelId} is unavailable or is not a text channel.`);
    }
  } catch (error) {
    logger.error({ err: error, giveawayId: giveaway.id }, "Could not finalize Discord giveaway");
  } finally {
    giveawaysInProgress.delete(giveaway.id);
  }
}

async function finalizeDueGiveaways(client: Client): Promise<void> {
  const activeGiveaways = await db
    .select()
    .from(discordGiveawaysTable)
    .where(or(eq(discordGiveawaysTable.status, "active"), eq(discordGiveawaysTable.status, "ending")));
  for (const giveaway of activeGiveaways) {
    if (giveaway.status === "ending" || giveaway.endsAt <= Date.now()) {
      await finalizeGiveaway(giveaway, client);
    }
  }
}

function extractUserId(value: string): string | null {
  const mention = value.match(/^<@!?(\d+)>$/);
  if (mention) return mention[1];
  return /^\d+$/.test(value) ? value : null;
}

async function fetchMember(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch(userId);
  } catch {
    return null;
  }
}

function formatAccountAge(timestamp: number): string {
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / (24 * 60 * 60 * 1000)));
  const years = Math.floor(days / 365);
  const months = Math.floor((days % 365) / 30);
  const remainingDays = days % 30;
  const parts: string[] = [];
  if (years) parts.push(`${years} year${years === 1 ? "" : "s"}`);
  if (months) parts.push(`${months} month${months === 1 ? "" : "s"}`);
  if (remainingDays || parts.length === 0) parts.push(`${remainingDays} day${remainingDays === 1 ? "" : "s"}`);
  return parts.join(", ");
}

function discordTimestamp(timestamp: number | null | undefined): string {
  if (!timestamp) return "Unknown";
  return `<t:${Math.floor(timestamp / 1000)}:F>\n(${formatAccountAge(timestamp)} ago)`;
}

function userInfoEmbed(member: GuildMember): EmbedBuilder {
  const user = member.user;
  const roleNames = member.roles.cache
    .filter((role) => role.id !== member.guild.id)
    .sort((left, right) => right.position - left.position)
    .map((role) => `<@&${role.id}>`)
    .join(", ");

  return winterEmbed(WINTER_COLORS.deepPine)
    .setAuthor({ name: "❄️ COMMUNITY PROFILE" })
    .setTitle(winterTitle("🎄", member.displayName))
    .setThumbnail(user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: "👤 Username", value: user.tag, inline: true },
      { name: "✨ Display name", value: member.displayName, inline: true },
      { name: "🆔 User ID", value: `\`${user.id}\``, inline: false },
      { name: "🗓️ Account created", value: discordTimestamp(user.createdTimestamp), inline: true },
      { name: "🏠 Joined this server", value: discordTimestamp(member.joinedTimestamp), inline: true },
      { name: "🤖 Bot account", value: user.bot ? "Yes" : "No", inline: true },
      { name: "🎭 Roles", value: roleNames || "No additional roles", inline: false },
    );
}

function warningCategoryLabel(category: WarningCategory): string {
  switch (category) {
    case "server":
    case "mild":
      return "🛡️ Server";
    case "verbal":
    case "medium":
      return "🗣️ Verbal warning";
    case "staff":
    case "high":
      return "🎄 Staff warning";
  }
}

function parseWarningCategory(value: string): WarningCategory | null {
  if (value === "server" || value === "verbal" || value === "staff") return value;
  return null;
}

function warningKey(guildId: string, userId: string): string {
  return `${guildId}:${userId}`;
}

function rolesEmbeds(guild: Guild): EmbedBuilder[] {
  const roles = [...guild.roles.cache.values()].sort((left, right) => right.position - left.position);
  const lines = roles.map(
    (role, index) =>
      `\`${String(index + 1).padStart(2, "0")}\` <@&${role.id}> — position ${role.position}${role.managed ? " • managed" : ""}`,
  );
  const chunks: string[] = [];
  for (let index = 0; index < lines.length; index += 40) {
    chunks.push(lines.slice(index, index + 40).join("\n"));
  }
  return chunks.map((description, index) =>
    winterEmbed(WINTER_COLORS.deepPine)
      .setAuthor({ name: "🎄 SERVER DIRECTORY" })
      .setTitle(winterTitle("🎭", index === 0 ? `Server roles • ${roles.length}` : `Server roles • ${index + 1}/${chunks.length}`))
      .setDescription(description),
  );
}

function serverInfoEmbed(guild: Guild): EmbedBuilder {
  const channels = [...guild.channels.cache.values()];
  const categories = channels.filter((channel) => channel.type === ChannelType.GuildCategory).length;
  const textChannels = channels.filter((channel) => channel.isTextBased()).length;
  const voiceChannels = channels.filter((channel) => channel.isVoiceBased()).length;
  const memberCount = guild.memberCount;
  const cachedBotCount = guild.members.cache.filter((member) => member.user.bot).size;
  const roleCount = Math.max(0, guild.roles.cache.size - 1);
  const verificationLabels = ["None", "Low", "Medium", "High", "Very high"];
  const verificationLevel = verificationLabels[guild.verificationLevel] ?? String(guild.verificationLevel);
  const boostLevel = String(guild.premiumTier).replace("TIER_", "Level ");

  return winterEmbed(WINTER_COLORS.pine)
    .setAuthor({ name: "❄️ COMMUNITY OVERVIEW" })
    .setTitle(winterTitle("🌲", `${guild.name} • Server overview`))
    .setThumbnail(guild.iconURL({ size: 256 }) ?? null)
    .addFields(
      { name: "👥 Members", value: String(memberCount), inline: true },
      { name: "🤖 Cached bots", value: `${cachedBotCount} (currently cached)`, inline: true },
      { name: "🎭 Roles", value: String(roleCount), inline: true },
      { name: "🗂️ Channels", value: String(channels.length), inline: true },
      { name: "💬 Text channels", value: String(textChannels), inline: true },
      { name: "🔊 Voice channels", value: String(voiceChannels), inline: true },
      { name: "📁 Categories", value: String(categories), inline: true },
      { name: "✨ Emojis", value: String(guild.emojis.cache.size), inline: true },
      { name: "🏷️ Stickers", value: String(guild.stickers.cache.size), inline: true },
      { name: "👑 Owner", value: `<@${guild.ownerId}>`, inline: true },
      { name: "🚀 Boosts", value: `${guild.premiumSubscriptionCount ?? 0} (${boostLevel})`, inline: true },
      { name: "🔐 Verification", value: verificationLevel, inline: true },
      { name: "📅 Created", value: discordTimestamp(guild.createdTimestamp), inline: false },
    )
    .setFooter({ text: `❄️ WINTER EDITION • SERVER ID ${guild.id}` });
}

function memberCountEmbed(guild: Guild): EmbedBuilder {
  const iconUrl = guild.iconURL({ size: 512 });
  const count = new Intl.NumberFormat("en-US").format(guild.memberCount);

  return winterEmbed(WINTER_COLORS.deepPine)
    .setAuthor({
      name: `${guild.name} • ❄️ WINTER COMMUNITY`,
      ...(iconUrl ? { iconURL: iconUrl } : {}),
    })
    .setTitle("🎄 A community in good company")
    .setDescription(`# 🎁 ${count}\n**members**\n\nThanks for making this community brighter.`)
    .setThumbnail(iconUrl)
    .setFooter({ text: "❄️ COMMUNITY • WINTER EDITION" });
}

function warningsFor(guildId: string, userId: string): WarningRecord[] {
  return warningRecords[warningKey(guildId, userId)] ?? [];
}

function warningPromptEmbed(guild: Guild, target: GuildMember, pending: PendingWarning): EmbedBuilder {
  return winterEmbed(WINTER_COLORS.gold)
    .setAuthor({ name: "🛡️ MODERATION • NEW RECORD" })
    .setTitle("🎄 Warning details")
    .setDescription("Choose a category, add a clear description, then confirm the warning.")
    .addFields(
      { name: "👤 Member", value: `<@${target.id}>`, inline: true },
      { name: "🏷️ Category", value: pending.category ? warningCategoryLabel(pending.category) : "Not selected", inline: true },
      { name: "📝 Description", value: pending.description || "Not set", inline: false },
    )
    .setFooter({ text: `❄️ ${guild.name} • WINTER MODERATION` });
}

function warningComponents(requestId: string, pending: PendingWarning): [
  ActionRowBuilder<StringSelectMenuBuilder>,
  ActionRowBuilder<ButtonBuilder>,
] {
  const categoryMenu = new StringSelectMenuBuilder()
    .setCustomId(`${WARNING_CATEGORY_PREFIX}${requestId}`)
    .setPlaceholder(pending.category ? `Category: ${warningCategoryLabel(pending.category)}` : "❄️ Choose warning category")
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel("Server")
        .setEmoji("🛡️")
        .setDescription("A server warning")
        .setValue("server")
        .setDefault(pending.category === "server"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Verbal warning")
        .setEmoji("🗣️")
        .setDescription("A verbal warning")
        .setValue("verbal")
        .setDefault(pending.category === "verbal"),
      new StringSelectMenuOptionBuilder()
        .setLabel("Staff warning")
        .setEmoji("🎄")
        .setDescription("A staff warning")
        .setValue("staff")
        .setDefault(pending.category === "staff"),
    );
  return [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(categoryMenu),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${WARNING_DESCRIPTION_PREFIX}${requestId}`)
        .setLabel("Add description")
        .setEmoji("📝")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${WARNING_SUBMIT_PREFIX}${requestId}`)
        .setLabel("Apply warning")
        .setEmoji("🎁")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`${WARNING_CANCEL_PREFIX}${requestId}`)
        .setLabel("Cancel")
        .setEmoji("↩️")
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

function warningListEmbed(target: GuildMember): EmbedBuilder {
  const records = warningsFor(target.guild.id, target.id);
  const lines = records
    .slice(-20)
    .reverse()
    .map(
      (record, index) =>
        `**${records.length - index}. ${warningCategoryLabel(record.category)}** — ${record.description}\nIssued by <@${record.moderatorId}> • <t:${Math.floor(record.createdAt / 1000)}:F>`,
    );
  return winterEmbed(records.length > 0 ? WINTER_COLORS.gold : WINTER_COLORS.holly)
    .setAuthor({ name: "❄️ MODERATION • MEMBER RECORD" })
    .setTitle(winterTitle(records.length > 0 ? "⚠️" : "🎄", `${target.displayName} • Warnings`))
    .setThumbnail(target.user.displayAvatarURL({ size: 256 }))
    .setDescription(lines.join("\n\n").slice(0, 4096) || "No warnings recorded.")
    .addFields(
      { name: "📋 Total warnings", value: `**${records.length}**`, inline: true },
      { name: "🔎 Showing", value: `${Math.min(records.length, 20)} most recent`, inline: true },
    );
}

function warningListComponentsByIds(
  guildId: string,
  userId: string,
  retryAppealId?: string,
): ActionRowBuilder<ButtonBuilder>[] {
  const buttons = [
    new ButtonBuilder()
      .setCustomId(`${WARNING_DELETE_PREFIX}${guildId}:${userId}`)
      .setLabel("Remove warning")
      .setEmoji("🧹")
      .setStyle(ButtonStyle.Danger),
  ];
  if (retryAppealId) {
    buttons.push(appealResendButton(retryAppealId));
  }
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(buttons),
  ];
}

function warningListComponents(target: GuildMember, retryAppealId?: string): ActionRowBuilder<ButtonBuilder>[] {
  return warningListComponentsByIds(target.guild.id, target.id, retryAppealId);
}

function warningDeleteComponents(target: GuildMember): [
  ActionRowBuilder<StringSelectMenuBuilder>,
  ActionRowBuilder<ButtonBuilder>,
] {
  const records = warningsFor(target.guild.id, target.id).slice(-25).reverse();
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${WARNING_DELETE_SELECT_PREFIX}${target.guild.id}:${target.id}`)
    .setPlaceholder("🧹 Choose a warning to remove")
    .addOptions(
      records.map((record, index) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`${index + 1}. ${warningCategoryLabel(record.category)}`.slice(0, 100))
          .setDescription(record.description.slice(0, 100) || "No description")
          .setValue(record.id),
      ),
    );
  return [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`${WARNING_DELETE_CANCEL_PREFIX}${target.guild.id}:${target.id}`)
        .setLabel("Cancel")
        .setEmoji("↩️")
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

function messageDayKey(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

type MessageCountResult = {
  total: number;
  today: number;
  thisWeek: number;
  thisMonth: number;
  historyIndexed: boolean;
};

async function countUserMessages(guildId: string, userId: string): Promise<MessageCountResult> {
  await messageStatsWriter.waitFor(guildId, userId);
  const [record] = await db
    .select()
    .from(discordMessageStatsTable)
    .where(
      and(
        eq(discordMessageStatsTable.guildId, guildId),
        eq(discordMessageStatsTable.userId, userId),
      ),
    )
    .limit(1);
  const daily = record?.daily ?? {};
  const counts = countMessageStats(daily, Number(record?.total ?? 0));
  return {
    ...counts,
    historyIndexed: record?.historyIndexed ?? false,
  };
}

function recordLiveMessage(message: Message): void {
  if (!message.guild || message.author.bot) return;
  void messageStatsWriter.persist(
    message.guild.id,
    message.author.id,
    messageDayKey(message.createdTimestamp),
  );
}

function messagesEmbed(target: GuildMember, result: MessageCountResult): EmbedBuilder {
  const embed = winterEmbed(WINTER_COLORS.frost)
    .setAuthor({ name: "❄️ COMMUNITY INSIGHTS" })
    .setTitle(winterTitle("📊", `${target.displayName} • Message activity`))
    .setThumbnail(target.user.displayAvatarURL({ size: 256 }))
    .setDescription("A clear view of this member's tracked activity.")
    .addFields(
      { name: "☀️ Today", value: `**${result.today.toLocaleString("en-US")}**`, inline: true },
      { name: "📆 This week", value: `**${result.thisWeek.toLocaleString("en-US")}**`, inline: true },
      { name: "🗓️ This month", value: `**${result.thisMonth.toLocaleString("en-US")}**`, inline: true },
      { name: "📨 All-time total", value: `**${result.total.toLocaleString("en-US")}**`, inline: false },
    );
  if (!result.historyIndexed) {
    embed.setDescription(
      "Live tracking is active. Messages sent before tracking began may not be included in the total.",
    );
  }
  return embed;
}

function quotaDate(timestamp: number): string {
  return `<t:${Math.floor(timestamp / 1000)}:D>`;
}

async function staffQuotaMessageCounts(
  guildId: string,
  windows: Map<string, { periodStart: number; periodEnd: number }>,
): Promise<Map<string, number>> {
  const userIds = [...windows.keys()];
  const counts = new Map(userIds.map((userId) => [userId, 0]));
  if (userIds.length === 0) return counts;
  await Promise.all(
    userIds.map((userId) => messageStatsWriter.waitFor(guildId, userId)),
  );
  const rows = await db
    .select({
      userId: discordMessageStatsTable.userId,
      daily: discordMessageStatsTable.daily,
    })
    .from(discordMessageStatsTable)
    .where(
      and(
        eq(discordMessageStatsTable.guildId, guildId),
        inArray(discordMessageStatsTable.userId, userIds),
      ),
    );
  for (const row of rows) {
    const window = windows.get(row.userId);
    if (!window) continue;
    let total = 0;
    for (const [day, dayCount] of Object.entries(row.daily ?? {})) {
      const dayStart = Date.parse(`${day}T00:00:00.000Z`);
      if (dayStart >= window.periodStart && dayStart < window.periodEnd) {
        total += Number(dayCount) || 0;
      }
    }
    counts.set(row.userId, total);
  }
  return counts;
}

async function getStaffQuotaSnapshot(
  guild: Guild,
  target: GuildMember,
): Promise<StaffQuotaSnapshot> {
  if (target.roles.cache.has(STAFF_QUOTA_EXEMPT_ROLE_ID)) {
    return { exempt: true };
  }
  if (!target.roles.cache.has(STAFF_TEAM_ROLE_ID)) {
    throw new Error("That member does not have the Staff Team role.");
  }
  const period = await ensureStaffQuotaPeriod(guild.id, target.id);
  const counts = await staffQuotaMessageCounts(
    guild.id,
    new Map([
      [
        target.id,
        { periodStart: period.periodStart, periodEnd: period.nextReviewAt },
      ],
    ]),
  );
  const messageCount = counts.get(target.id) ?? 0;
  return {
    exempt: false,
    periodStart: period.periodStart,
    periodEnd: period.nextReviewAt,
    messageCount,
    passed: messageCount >= STAFF_QUOTA_LIMIT,
  };
}

function staffQuotaEmbed(
  target: GuildMember,
  snapshot: StaffQuotaSnapshot,
  review = false,
  warningIssued = false,
): EmbedBuilder {
  if (snapshot.exempt) {
    return winterEmbed(WINTER_COLORS.holly)
      .setAuthor({ name: "❄️ STAFF QUOTA • EXEMPTION" })
      .setTitle(winterTitle("⛄", "Quota exemption"))
      .setThumbnail(target.user.displayAvatarURL({ size: 256 }))
      .setDescription(
        [
          `Staff Member: <@${target.id}>`,
          "The player does not have to meet the quota!",
          "No quota warning will be issued while this exemption role is held.",
        ].join("\n"),
      )
      .setFooter({ text: "❄️ STAFF QUOTA • EXEMPT" });
  }
  const status = snapshot.passed ? "MET QUOTA" : "DID NOT MEET QUOTA";
  return winterEmbed(snapshot.passed ? WINTER_COLORS.holly : WINTER_COLORS.cranberry)
    .setAuthor({ name: "❄️ STAFF QUOTA • 10-DAY PERIOD" })
    .setTitle(winterTitle(snapshot.passed ? "✅" : "⚠️", review ? "Staff quota review" : "Staff quota check"))
    .setThumbnail(target.user.displayAvatarURL({ size: 256 }))
    .setDescription(
      [
        `Staff Member: <@${target.id}>`,
        `Status: **${warningIssued ? "STAFF WARNING ISSUED" : status}**`,
      ].join("\n"),
    )
    .addFields(
      {
        name: "📊 Message progress",
        value: `${winterProgress(snapshot.messageCount, STAFF_QUOTA_LIMIT)}\n**${snapshot.messageCount.toLocaleString("en-US")} / ${STAFF_QUOTA_LIMIT}** messages`,
        inline: false,
      },
      {
        name: "🗓️ Review period",
        value: `${quotaDate(snapshot.periodStart)} → ${quotaDate(snapshot.periodEnd)}`,
        inline: false,
      },
    )
    .setFooter({ text: "❄️ STAFF QUOTA • REVIEW EVERY 10 DAYS" });
}

function staffQuotaWarningButton(review: StaffQuotaReview, target: GuildMember): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(
        `${STAFF_QUOTA_WARNING_PREFIX}${review.guildId}:${review.userId}:${review.periodStart}`,
      )
      .setLabel(`Issue warning • ${target.user.username}`.slice(0, 80))
      .setEmoji("⚠️")
      .setStyle(ButtonStyle.Danger),
  );
}

async function sendStaffQuotaReview(
  guild: Guild,
  target: GuildMember,
  review: StaffQuotaReview,
): Promise<void> {
  if (review.notificationMessageId) return;
  const now = Date.now();
  const [claimed] = await db
    .update(discordStaffQuotaReviewsTable)
    .set({ notificationClaimedAt: now })
    .where(
      and(
        eq(discordStaffQuotaReviewsTable.guildId, review.guildId),
        eq(discordStaffQuotaReviewsTable.userId, review.userId),
        eq(discordStaffQuotaReviewsTable.periodStart, review.periodStart),
        isNull(discordStaffQuotaReviewsTable.notificationMessageId),
        or(
          isNull(discordStaffQuotaReviewsTable.notificationClaimedAt),
          lte(discordStaffQuotaReviewsTable.notificationClaimedAt, now - 5 * 60 * 1000),
        ),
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
    const message = await channel.send({
      embeds: [
        staffQuotaEmbed(
          target,
          {
            exempt: false,
            periodStart: review.periodStart,
            periodEnd: review.periodEnd,
            messageCount: review.messageCount,
            passed: review.passed,
          },
          true,
        ),
      ],
      components: review.passed ? [] : [staffQuotaWarningButton(review, target)],
      allowedMentions: { parse: [] },
    });
    await db
      .update(discordStaffQuotaReviewsTable)
      .set({ notificationMessageId: message.id })
      .where(
        and(
          eq(discordStaffQuotaReviewsTable.guildId, review.guildId),
          eq(discordStaffQuotaReviewsTable.userId, review.userId),
          eq(discordStaffQuotaReviewsTable.periodStart, review.periodStart),
        ),
      );
  } catch (error) {
    await db
      .update(discordStaffQuotaReviewsTable)
      .set({ notificationClaimedAt: null })
      .where(
        and(
          eq(discordStaffQuotaReviewsTable.guildId, review.guildId),
          eq(discordStaffQuotaReviewsTable.userId, review.userId),
          eq(discordStaffQuotaReviewsTable.periodStart, review.periodStart),
          eq(discordStaffQuotaReviewsTable.notificationClaimedAt, now),
        ),
      );
    logger.error(
      { err: error, guildId: guild.id, userId: review.userId },
      "Could not send staff quota review",
    );
  }
}

async function handleStaffQuotaWarning(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(STAFF_QUOTA_WARNING_PREFIX)) return false;
  const [guildId, userId, rawPeriodStart] = interaction.customId
    .slice(STAFF_QUOTA_WARNING_PREFIX.length)
    .split(":");
  const periodStart = Number(rawPeriodStart);
  if (!interaction.guild || interaction.guild.id !== guildId || !userId || !Number.isFinite(periodStart)) {
    await interaction.reply({ content: "This staff quota action is invalid.", ephemeral: true });
    return true;
  }
  const actor = interaction.guild.members.cache.get(interaction.user.id);
  if (!actor || !canPromote(actor)) {
    await interaction.reply({
      content: "Only Leaders and higher can issue this staff warning.",
      ephemeral: true,
    });
    return true;
  }
  const modal = new ModalBuilder()
    .setCustomId(`${STAFF_QUOTA_WARNING_MODAL_PREFIX}${guildId}:${userId}:${periodStart}`)
    .setTitle("Give Staff Warning");
  const reasonInput = new TextInputBuilder()
    .setCustomId("staff-quota-reason")
    .setLabel("Reason for this staff warning")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Enter the reason that will be recorded and sent with the appeal.")
    .setRequired(true)
    .setMinLength(5)
    .setMaxLength(800);
  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(reasonInput));
  await interaction.showModal(modal);
  return true;
}

async function handleStaffQuotaWarningModal(
  interaction: ModalSubmitInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith(STAFF_QUOTA_WARNING_MODAL_PREFIX)) return false;
  await interaction.deferReply({ ephemeral: true });
  const [guildId, userId, rawPeriodStart] = interaction.customId
    .slice(STAFF_QUOTA_WARNING_MODAL_PREFIX.length)
    .split(":");
  const periodStart = Number(rawPeriodStart);
  if (!interaction.guild || interaction.guild.id !== guildId || !userId || !Number.isFinite(periodStart)) {
    await interaction.editReply("This staff quota action is invalid.");
    return true;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  if (!actor || !canPromote(actor)) {
    await interaction.editReply("Only Leaders and higher can issue this staff warning.");
    return true;
  }
  const [review] = await db
    .select()
    .from(discordStaffQuotaReviewsTable)
    .where(
      and(
        eq(discordStaffQuotaReviewsTable.guildId, guildId),
        eq(discordStaffQuotaReviewsTable.userId, userId),
        eq(discordStaffQuotaReviewsTable.periodStart, periodStart),
      ),
    )
    .limit(1);
  if (!review || review.passed) {
    await interaction.editReply("This quota review is no longer available.");
    return true;
  }
  const target = await fetchMember(interaction.guild, userId);
  if (!target) {
    await interaction.editReply("The staff member is no longer in this server.");
    return true;
  }
  const reason = interaction.fields.getTextInputValue("staff-quota-reason").trim().slice(0, 800);
  if (reason.length < 5) {
    await interaction.editReply("Enter a reason of at least five characters.");
    return true;
  }
  const warningId = `quota-${guildId}-${userId}-${periodStart}`;
  const warning: WarningRecord = {
    id: warningId,
    guildId,
    userId,
    moderatorId: interaction.user.id,
    category: "staff",
    description: [
      `Reason: ${reason}`,
      `Quota: ${review.messageCount}/${STAFF_QUOTA_LIMIT} messages.`,
      `Period: ${new Date(review.periodStart).toISOString().slice(0, 10)} through ${new Date(review.periodEnd).toISOString().slice(0, 10)}.`,
    ].join("\n"),
    createdAt: Date.now(),
  };
  const issued = await db.transaction(async (transaction) => {
    const [claimedReview] = await transaction
      .update(discordStaffQuotaReviewsTable)
      .set({ warningId })
      .where(
        and(
          eq(discordStaffQuotaReviewsTable.guildId, guildId),
          eq(discordStaffQuotaReviewsTable.userId, userId),
          eq(discordStaffQuotaReviewsTable.periodStart, periodStart),
          eq(discordStaffQuotaReviewsTable.passed, false),
          isNull(discordStaffQuotaReviewsTable.warningId),
        ),
      )
      .returning();
    if (!claimedReview) return false;
    await transaction.insert(discordWarningsTable).values(warningDatabaseValues(warning));
    return true;
  });
  if (!issued) {
    await interaction.editReply("A staff warning has already been issued for this quota period.");
    return true;
  }

  const userWarningKey = warningKey(guildId, userId);
  const records = warningRecords[userWarningKey] ?? [];
  warningRecords[userWarningKey] = [...records, warning];
  const appealDelivery = await sendAppealDm(
    target,
    "warning",
    warning.description,
    warning.id,
  );
  await logModerationAction(interaction.guild, WARNING_LOG_CHANNEL_ID, "Staff quota warning issued", [
    { name: "Staff member", value: `<@${userId}> (${userId})` },
    { name: "Warned by", value: `<@${interaction.user.id}> (${interaction.user.id})` },
    { name: "Messages", value: `${review.messageCount}/${STAFF_QUOTA_LIMIT}`, inline: true },
    { name: "Period", value: `${quotaDate(review.periodStart)} – ${quotaDate(review.periodEnd)}`, inline: true },
    { name: "Reason", value: warning.description },
  ]);
  if (review.notificationMessageId) {
    try {
      const channel = interaction.guild.channels.cache.get(STAFF_QUOTA_CHANNEL_ID)
        ?? (await interaction.guild.channels.fetch(STAFF_QUOTA_CHANNEL_ID));
      if (channel?.isTextBased()) {
        const quotaMessage = await channel.messages.fetch(review.notificationMessageId);
        await quotaMessage.edit({
          embeds: [
            staffQuotaEmbed(
              target,
              {
                exempt: false,
                periodStart: review.periodStart,
                periodEnd: review.periodEnd,
                messageCount: review.messageCount,
                passed: review.passed,
              },
              true,
              true,
            ),
          ],
          components: [],
        });
      }
    } catch (error) {
      logger.warn(
        { err: error, guildId, userId, messageId: review.notificationMessageId },
        "Could not update staff quota review after warning",
      );
    }
  }
  await interaction.editReply({
    content: `Staff warning recorded for ${target.user.username}.${appealDeliverySummary(appealDelivery, appealDelivery.status === "dm_failed")}`,
    components:
      appealDelivery.status === "dm_failed"
        ? appealResendComponents(appealDelivery.appealId)
        : [],
  });
  return true;
}

function appealActionLabel(action: AppealAction): string {
  return action === "mute" ? "MUTE" : action === "ban" ? "BAN" : "WARNING";
}

function appealEmbed(record: AppealRecord, description: string): EmbedBuilder {
  const statusIcon = record.status === "pending" ? "⏳" : record.status === "accepted" ? "✅" : "❌";
  return winterEmbed(record.status === "accepted" ? WINTER_COLORS.holly : WINTER_COLORS.cranberry)
    .setAuthor({ name: "❄️ LEO MODERATION • APPEALS" })
    .setTitle(winterTitle("🎁", `${appealActionLabel(record.action)} appeal`))
    .setDescription(description)
    .addFields(
      { name: "🛡️ Moderation reason", value: record.reason.slice(0, 1024), inline: false },
      ...(record.appealReason
        ? [{ name: "✉️ Member's appeal reason", value: record.appealReason.slice(0, 1024), inline: false }]
        : []),
      { name: "📌 Status", value: `${statusIcon} ${record.status.toUpperCase()}`, inline: true },
      { name: "🆔 User ID", value: `\`${record.userId}\``, inline: true },
    )
    .setFooter({ text: "❄️ APPEALS • WINTER EDITION" })
    .setTimestamp(record.createdAt);
}

function appealButtons(recordId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${APPEAL_OPEN_PREFIX}${recordId}`)
      .setLabel("APPEAL")
      .setEmoji("✉️")
      .setStyle(ButtonStyle.Primary),
  );
}

function appealResendButton(recordId: string): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(`${APPEAL_RESEND_PREFIX}${recordId}`)
    .setLabel("Retry appeal DM")
    .setEmoji("📨")
    .setStyle(ButtonStyle.Secondary);
}

function appealResendComponents(recordId: string): ActionRowBuilder<ButtonBuilder>[] {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(appealResendButton(recordId)),
  ];
}

async function deliverAppealDm(user: User, record: AppealRecord, guildName: string): Promise<boolean> {
  try {
    await user.send({
      embeds: [
        appealEmbed(
          record,
          `You received a ${appealActionLabel(record.action).toLowerCase()} on **${guildName}**. Use the button below and explain why you are appealing.`,
        ),
      ],
      components: [appealButtons(record.id)],
    });
    return true;
  } catch (error) {
    logger.warn(
      { err: error, userId: record.userId, guildId: record.guildId, appealId: record.id },
      "Could not send Discord appeal DM",
    );
    return false;
  }
}

function appealRequestButtons(record: AppealRecord): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${APPEAL_ACCEPT_PREFIX}${record.id}`)
      .setLabel("Accept appeal")
      .setEmoji("✅")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`${APPEAL_REJECT_PREFIX}${record.id}`)
      .setLabel("Reject appeal")
      .setEmoji("❌")
      .setStyle(ButtonStyle.Danger),
  );
}

async function sendAppealDm(
  target: GuildMember,
  action: AppealAction,
  reason: string,
  warningId?: string,
): Promise<AppealDeliveryResult> {
  const id = `${action}-${target.guild.id}-${target.id}-${Date.now()}`;
  const record: AppealRecord = {
    id,
    guildId: target.guild.id,
    userId: target.id,
    action,
    warningId,
    reason,
    createdAt: Date.now(),
    status: "pending",
  };
  try {
    await persistAppealRecord(record);
  } catch (error) {
    logger.error({ err: error, appealId: id }, "Could not persist Discord appeal record");
    return { status: "record_failed" };
  }
  appealRecords[id] = record;
  const delivered = await deliverAppealDm(target.user, record, target.guild.name);
  return delivered ? { status: "sent", appealId: id } : { status: "dm_failed", appealId: id };
}

function appealDeliverySummary(result: AppealDeliveryResult, retryAvailable = false): string {
  if (result.status === "sent") {
    return " The appeal button and moderation reason were sent by DM.";
  }
  if (result.status === "dm_failed") {
    return retryAvailable
      ? " The warning is saved, but Discord blocked the DM. Ask the member to allow DMs from server members, then use **Retry appeal DM** below."
      : " The action is saved, but Discord blocked the appeal DM. The member may have DMs from server members disabled.";
  }
  return " The moderation action is saved, but I could not save the appeal record; check the bot/database logs.";
}

async function logCommand(guild: Guild, userId: string, command: string): Promise<void> {
  try {
    const channel = guild.channels.cache.get(COMMAND_LOG_CHANNEL_ID);
    if (!channel || !channel.isTextBased()) return;
    await channel.send({
      embeds: [
        winterEmbed(WINTER_COLORS.frost)
          .setAuthor({ name: "❄️ LEO MODERATION • AUDIT LOG" })
          .setTitle("📜 Command used")
          .addFields(
            { name: "⌨️ Command", value: command.slice(0, 1024), inline: false },
            { name: "👤 User", value: `<@${userId}>`, inline: true },
            { name: "🆔 User ID", value: `\`${userId}\``, inline: true },
          )
      ],
    });
  } catch (error) {
    logger.warn({ err: error, guildId: guild.id }, "Could not log Discord command");
  }
}

async function logModerationAction(
  guild: Guild,
  channelId: string,
  title: string,
  fields: Array<{ name: string; value: string; inline?: boolean }>,
  color: number = WINTER_COLORS.cranberry,
): Promise<void> {
  try {
    const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId));
    if (!channel?.isTextBased()) {
      logger.warn({ guildId: guild.id, channelId }, "Moderation log channel is missing or is not text based");
      return;
    }
    await channel.send({
      embeds: [
        winterEmbed(color)
          .setColor(color)
          .setAuthor({ name: "❄️ LEO MODERATION • AUDIT LOG" })
          .setTitle(winterTitle("🛡️", title))
          .addFields(
            fields.slice(0, 25).map((field) => ({
              ...field,
              name: field.name.slice(0, 256),
              value: (field.value || "—").slice(0, 1024),
            })),
          )
          .setTimestamp(),
      ],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.warn({ err: error, guildId: guild.id, channelId, title }, "Could not log Discord moderation action");
  }
}

function hierarchyAllowsAction(actor: GuildMember, target: GuildMember): boolean {
  if (actor.id === target.id) return false;
  if (actor.guild.ownerId === actor.id) return true;
  return actor.roles.highest.position > target.roles.highest.position;
}

async function clearAfk(member: GuildMember): Promise<boolean> {
  const key = afkKey(member.guild.id, member.id);
  const record = afkRecords[key];
  if (!record) return false;

  delete afkRecords[key];
  await persistAfkRecords();
  try {
    if (member.manageable) {
      await member.setNickname(record.originalNickname, "AFK status cleared");
    }
  } catch (error) {
    logger.warn({ err: error, guildId: member.guild.id, userId: member.id }, "Could not restore AFK nickname");
  }
  return true;
}

async function setAfk(member: GuildMember, reason: string): Promise<string> {
  const key = afkKey(member.guild.id, member.id);
  const existing = afkRecords[key];
  const originalNickname = existing?.originalNickname ?? member.nickname;
  const nicknameBase = existing?.originalNickname ?? member.nickname ?? member.user.username;
  const nextNickname = `${AFK_PREFIX}${nicknameBase}`.slice(0, 32);

  afkRecords[key] = {
    guildId: member.guild.id,
    userId: member.id,
    originalNickname,
    reason,
    since: Date.now(),
  };
  await persistAfkRecords();

  try {
    if (member.manageable && member.nickname !== nextNickname) {
      await member.setNickname(nextNickname, `AFK: ${reason}`);
    }
  } catch (error) {
    logger.warn({ err: error, guildId: member.guild.id, userId: member.id }, "Could not set AFK nickname");
    return "Your AFK status is active, but I could not update your nickname. Check the bot's role hierarchy.";
  }
  return `You are now AFK. Your nickname was updated. Reason: **${reason}**`;
}

function manageableRoleCandidates(guild: Guild, actor: GuildMember): Role[] {
  const botMember = guild.members.me;
  if (!botMember) return [];
  return guild.roles.cache
    .filter(
      (role) =>
        PROMOTION_TARGET_ROLE_IDS.has(role.id) &&
        role.id !== guild.id &&
        !role.managed &&
        role.position < botMember.roles.highest.position &&
        (guild.ownerId === actor.id || role.position < actor.roles.highest.position),
    )
    .sort((left, right) => right.position - left.position)
    .first(25);
}

function availablePromotionRoles(guild: Guild, actor: GuildMember, target: GuildMember): Role[] {
  return manageableRoleCandidates(guild, actor).filter(
    (role) =>
      !target.roles.cache.has(role.id) &&
      role.position > target.roles.highest.position,
  );
}

function availableDemotionRoles(guild: Guild, actor: GuildMember, target: GuildMember): Role[] {
  return manageableRoleCandidates(guild, actor).filter(
    (role) => !target.roles.cache.has(role.id) && role.position < target.roles.highest.position,
  );
}

function currentPromotionRoles(target: GuildMember, selectedRoleId?: string): Role[] {
  const botMember = target.guild.members.me;
  return target.roles.cache
    .filter(
      (role) =>
        PROMOTION_TARGET_ROLE_IDS.has(role.id) &&
        role.id !== selectedRoleId &&
        !role.managed &&
        role.id !== target.guild.id &&
        (!botMember || role.position < botMember.roles.highest.position),
    )
    .sort((left, right) => right.position - left.position)
    .map((role) => role);
}

function noRolesEmbed(action: "promote" | "demote"): EmbedBuilder {
  return winterEmbed(WINTER_COLORS.gold)
    .setAuthor({ name: "🎄 LEADERSHIP • ROLE MANAGEMENT" })
    .setTitle(winterTitle("⚠️", action === "promote" ? "No higher role available" : "No lower role available"))
    .setDescription(
      action === "promote"
        ? "There is no higher Moderator, Administrator, or Leader role available to assign to this member."
        : "There is no unused Moderator, Administrator, or Leader role below this member's current role.",
    );
}

function promotionPayload(
  guild: Guild,
  actor: GuildMember,
  target: GuildMember,
  reason: string,
  requestId: string,
  action: "promote" | "demote",
): {
  embeds: EmbedBuilder[];
  components: Array<ActionRowBuilder<StringSelectMenuBuilder> | ActionRowBuilder<ButtonBuilder>>;
} {
  const roles =
    action === "promote"
      ? availablePromotionRoles(guild, actor, target)
      : availableDemotionRoles(guild, actor, target);
  const lines = roles.map((role, index) => {
    return `\`${String(index + 1).padStart(2, "0")}\` <@&${role.id}> — position ${role.position}`;
  });
  const roleOptions =
    lines.length > 0
      ? `**Available roles**\n${lines.join("\n")}`
      : "No role is available below your role and the bot's highest role.";

  const embed = winterEmbed(WINTER_COLORS.deepPine)
    .setAuthor({ name: action === "promote" ? "🎄 LEADERSHIP • PROMOTION" : "❄️ LEADERSHIP • DEMOTION" })
    .setTitle(winterTitle(action === "promote" ? "🎁" : "🧭", action === "promote" ? "Promotion role selection" : "Demotion role selection"))
    .setDescription(
      `**👤 Member:** <@${target.id}>\n**📝 Reason:** ${reason}\n\n${roleOptions}`.slice(0, 4096),
    )
    .setFooter({
      text:
        action === "promote"
          ? "Choose one role • it replaces the current managed role • WINTER EDITION"
          : "Choose one lower role • it replaces the current managed role • WINTER EDITION",
    });

  if (roles.length === 0) {
    return { embeds: [embed], components: [] };
  }

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${PROMOTION_SELECT_PREFIX}${requestId}`)
    .setPlaceholder(action === "promote" ? "🎁 Choose the new role" : "❄️ Choose a lower role")
    .addOptions(
      roles.map((role, index) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(role.name.slice(0, 100))
          .setDescription(`🎖️ Position ${role.position} • replaces current managed role`.slice(0, 100))
          .setValue(role.id),
      ),
    );

  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${PROMOTION_CANCEL_PREFIX}${requestId}`)
          .setLabel("Cancel")
          .setEmoji("↩️")
          .setStyle(ButtonStyle.Secondary),
      ),
    ],
  };
}

async function handleMute(
  actor: GuildMember,
  target: GuildMember,
  durationInput: string,
  reason: string,
): Promise<string> {
  const duration = parseDuration(durationInput);
  if (!duration) {
    return "Invalid duration. Use a value from 1 second up to 7 days, for example `30m`, `2h`, or `7d`.";
  }
  if (!hierarchyAllowsAction(actor, target)) {
    return "You cannot mute yourself or a member with an equal or higher role.";
  }
  if (target.id === target.guild.ownerId) {
    return "The server owner cannot be muted by the bot.";
  }
  if (!target.moderatable) {
    return "I cannot mute that member. Move my bot role above the target member's highest role.";
  }

  try {
    await target.timeout(duration, reason);
    const appealDelivery = await sendAppealDm(target, "mute", reason);
    return `Muted <@${target.id}> for **${formatDuration(duration)}**. Reason: **${reason}**${appealDeliverySummary(appealDelivery)}`;
  } catch (error) {
    logger.warn({ err: error, guildId: target.guild.id, userId: target.id }, "Discord mute failed");
    return "I could not mute that member. Check my Moderate Members permission and role hierarchy.";
  }
}

async function handleUnmute(
  actor: GuildMember,
  target: GuildMember,
  reason: string,
): Promise<string> {
  if (!hierarchyAllowsAction(actor, target)) {
    return "You cannot unmute yourself or a member with an equal or higher role.";
  }
  if (target.id === target.guild.ownerId) {
    return "The server owner cannot be unmuted by the bot.";
  }
  if (!target.moderatable) {
    return "I cannot unmute that member. Move my bot role above the target member's highest role.";
  }
  try {
    await target.timeout(null, reason);
    return `Unmuted <@${target.id}>. Reason: **${reason}**`;
  } catch (error) {
    logger.warn({ err: error, guildId: target.guild.id, userId: target.id }, "Discord unmute failed");
    return "I could not unmute that member. Check my Moderate Members permission and role hierarchy.";
  }
}

const EIGHT_BALL_ANSWERS = [
  "Yes.",
  "No.",
  "Definitely.",
  "Probably not.",
  "Ask again later.",
  "It is certain.",
  "Very likely.",
  "The signs point to yes.",
  "I cannot tell right now.",
];

function eightBallAnswer(): string {
  return EIGHT_BALL_ANSWERS[Math.floor(Math.random() * EIGHT_BALL_ANSWERS.length)] ?? "Ask again later.";
}

async function handleMuteInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.reply({ content: "I could not find that server member.", ephemeral: true });
    return;
  }
  if (!canModerate(actor)) {
    await interaction.reply({ content: "You do not have an authorized moderation role.", ephemeral: true });
    return;
  }

  const result = await handleMute(
    actor,
    target,
    interaction.options.getString("time", true),
    interaction.options.getString("reason", true),
  );
  await interaction.reply({ content: result });
  if (result.startsWith("Muted ")) {
    await logCommand(interaction.guild, interaction.user.id, `/mute user=${target.id}`);
  }
}

async function handleUnmuteInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.reply({ content: "I could not find that server member.", ephemeral: true });
    return;
  }
  if (!canAdministrate(actor)) {
    await interaction.reply({ content: "Only Administrators and higher can use unmute.", ephemeral: true });
    return;
  }
  const result = await handleUnmute(actor, target, interaction.options.getString("reason", true));
  await interaction.reply({ content: result });
  if (result.startsWith("Unmuted ")) {
    await logCommand(interaction.guild, interaction.user.id, `/unmute user=${target.id}`);
  }
}

async function handleEightBallInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const question = interaction.options.getString("question", true).trim();
  await interaction.reply({
    embeds: [
      winterEmbed(WINTER_COLORS.frost)
        .setAuthor({ name: "❄️ THE WINTER ORACLE" })
        .setTitle("🎱 Ask the 8-ball")
        .addFields(
          { name: "💭 Your question", value: question.slice(0, 1024), inline: false },
          { name: "✨ The answer", value: eightBallAnswer(), inline: false },
        ),
    ],
  });
}

async function handleAfkInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  if (!actor) {
    await interaction.reply({ content: "I could not find your server member profile.", ephemeral: true });
    return;
  }
  if (!canModerate(actor)) {
    await interaction.reply({ content: "You do not have an authorized role for this command.", ephemeral: true });
    return;
  }
  await interaction.reply({
    content: await setAfk(actor, interaction.options.getString("reason", true)),
  });
}

async function handleWhoisInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.reply({ content: "I could not find that server member.", ephemeral: true });
    return;
  }
  if (!canModerate(actor)) {
    await interaction.reply({ content: "You do not have an authorized moderation role.", ephemeral: true });
    return;
  }
  await interaction.reply({ embeds: [userInfoEmbed(target)] });
  await logCommand(interaction.guild, interaction.user.id, `/whois user=${target.id}`);
}

async function handleMessagesInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.editReply("I could not find that server member.");
    return;
  }
  if (!canModerate(actor)) {
    await interaction.editReply("You do not have an authorized moderation role.");
    return;
  }

  try {
    const result = await countUserMessages(interaction.guild.id, target.id);
    await interaction.editReply({ embeds: [messagesEmbed(target, result)] });
    await logCommand(interaction.guild, interaction.user.id, `/messages user=${target.id}`);
  } catch (error) {
    logger.warn(
      { err: error, guildId: interaction.guild.id, userId: target.id },
      "Discord message statistics lookup failed",
    );
    await interaction.editReply("I could not load this member's message statistics. Please try again.");
  }
}

async function handleQuotaCheckInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  if (!actor || !canAdministrate(actor)) {
    await interaction.editReply("Only Management and higher can check staff quotas.");
    return;
  }
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!target) {
    await interaction.editReply("I could not find that server member.");
    return;
  }
  try {
    const snapshot = await getStaffQuotaSnapshot(interaction.guild, target);
    await interaction.editReply({ embeds: [staffQuotaEmbed(target, snapshot)] });
    await logCommand(interaction.guild, interaction.user.id, `/quota-check user=${target.id}`);
  } catch (error) {
    await interaction.editReply(error instanceof Error ? error.message : "Quota lookup failed.");
  }
}

async function handleRolesInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  await interaction.reply({ embeds: rolesEmbeds(interaction.guild) });
}

async function handleServerInfoInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  await interaction.reply({ embeds: [serverInfoEmbed(interaction.guild)] });
  await logCommand(interaction.guild, interaction.user.id, "/serverinfo");
}

async function handleMemberCountInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  await interaction.reply({ embeds: [memberCountEmbed(interaction.guild)] });
}

async function handleAnnounceInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  if (!actor || !canPromote(actor)) {
    await interaction.editReply("Only Leaders and higher can post announcements.");
    return;
  }

  const selectedChannel = interaction.options.getChannel("channel", true);
  const channel = interaction.guild.channels.cache.get(selectedChannel.id);
  const text = interaction.options.getString("text", true).trim();
  if (
    !channel ||
    (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)
  ) {
    await interaction.editReply("Choose a text or announcement channel from this server.");
    return;
  }
  if (!text || text.length > 2000) {
    await interaction.editReply("Enter announcement text of 1–2000 characters.");
    return;
  }

  try {
    await channel.send({ content: text, allowedMentions: { parse: ["users"] } });
  } catch (error) {
    logger.warn(
      { err: error, guildId: interaction.guild.id, channelId: channel.id },
      "Discord announcement could not be posted",
    );
    await interaction.editReply("I could not post in that channel. Check that I can view it and send messages there.");
    return;
  }

  await logCommand(interaction.guild, interaction.user.id, `/announce channel=${channel.id}`);
  await interaction.editReply(`Announcement posted in <#${channel.id}>.`);
}

async function handleGiveawayInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const guild = interaction.guild;
  const actor = await fetchMember(guild, interaction.user.id);
  if (!actor || (!canModerate(actor) && !actor.roles.cache.has(GIVEAWAY_HOST_ROLE_ID))) {
    await interaction.editReply(
      "You need a moderator role or the authorized giveaway-host role to create giveaways.",
    );
    return;
  }

  const selectedChannel = interaction.options.getChannel("channel", true);
  const channel = guild.channels.cache.get(selectedChannel.id);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    await interaction.editReply("Choose a text or announcement channel from this server.");
    return;
  }

  const winnerCount = interaction.options.getInteger("winners", true);
  if (!Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 20) {
    await interaction.editReply("Choose between 1 and 20 winners.");
    return;
  }

  const durationInput = interaction.options.getString("duration", true);
  const duration = parseGiveawayDuration(durationInput);
  if (!duration) {
    await interaction.editReply(
      "Enter a duration from 1 minute to 30 days, such as `15m`, `2h`, or `3d`.",
    );
    return;
  }

  const title = interaction.options.getString("title", true).trim();
  if (!title || title.length > 100) {
    await interaction.editReply("Enter a giveaway title between 1 and 100 characters.");
    return;
  }

  const rewardRole = interaction.options.getRole("winner_role");
  if (rewardRole) {
    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (
      rewardRole.id === guild.id ||
      rewardRole.managed ||
      !botMember ||
      !botMember.permissions.has(PermissionFlagsBits.ManageRoles) ||
      rewardRole.position >= botMember.roles.highest.position
    ) {
      await interaction.editReply(
        "I cannot award that role. Check my Manage Roles permission and make sure my highest role is above the reward role.",
      );
      return;
    }
  }

  const createdAt = Date.now();
  const giveaway: typeof discordGiveawaysTable.$inferInsert = {
    id: interaction.id,
    guildId: guild.id,
    channelId: channel.id,
    messageId: "pending",
    hostId: interaction.user.id,
    title,
    winnerCount,
    endsAt: createdAt + duration,
    rewardRoleId: rewardRole?.id ?? null,
    status: "active",
    createdAt,
    endedAt: null,
    winnerIds: null,
  };

  let postedMessage: Message | null = null;
  try {
    await db.insert(discordGiveawaysTable).values(giveaway);
    postedMessage = await channel.send({
      embeds: [giveawayEmbed(giveaway as GiveawayRecord, 0)],
      components: [giveawayJoinButton(giveaway.id)],
      allowedMentions: { parse: [] },
    });
    await db
      .update(discordGiveawaysTable)
      .set({ messageId: postedMessage.id })
      .where(eq(discordGiveawaysTable.id, giveaway.id));
  } catch (error) {
    await db.delete(discordGiveawaysTable).where(eq(discordGiveawaysTable.id, giveaway.id)).catch(() => undefined);
    if (postedMessage) await postedMessage.delete().catch(() => undefined);
    logger.error(
      { err: error, guildId: guild.id, channelId: channel.id, giveawayId: giveaway.id },
      "Could not create Discord giveaway",
    );
    await interaction.editReply(
      "I could not create the giveaway. Check that I can send messages and embeds in the selected channel.",
    );
    return;
  }

  await interaction.editReply(`Giveaway created in <#${channel.id}> and ends <t:${Math.floor(giveaway.endsAt / 1000)}:R>.`);
  await logCommand(guild, interaction.user.id, `/giveaway channel=${channel.id}`);
}

async function handleGiveawayButton(interaction: Interaction): Promise<boolean> {
  if (!interaction.isButton() || !interaction.customId.startsWith(GIVEAWAY_JOIN_PREFIX)) {
    return false;
  }

  await interaction.deferUpdate();
  const giveawayId = interaction.customId.slice(GIVEAWAY_JOIN_PREFIX.length);
  try {
    const [giveaway] = await db
      .select()
      .from(discordGiveawaysTable)
      .where(eq(discordGiveawaysTable.id, giveawayId))
      .limit(1);

    if (!giveaway || giveaway.guildId !== interaction.guildId) {
      await interaction.followUp({ content: "This giveaway could not be found.", ephemeral: true });
      return true;
    }
    if (giveaway.status !== "active" || giveaway.endsAt <= Date.now()) {
      await interaction.followUp({ content: "This giveaway has ended.", ephemeral: true });
      if (giveaway.status === "active") void finalizeGiveaway(giveaway, interaction.client);
      return true;
    }
    if (interaction.user.bot) {
      await interaction.followUp({ content: "Bots cannot enter giveaways.", ephemeral: true });
      return true;
    }

    const [entry] = await db
      .insert(discordGiveawayEntriesTable)
      .values({ giveawayId, userId: interaction.user.id, joinedAt: Date.now() })
      .onConflictDoNothing()
      .returning({ userId: discordGiveawayEntriesTable.userId });
    const participantCount = await giveawayParticipantCount(giveawayId);
    await interaction.editReply({
      embeds: [giveawayEmbed(giveaway, participantCount)],
      components: [giveawayJoinButton(giveawayId)],
      allowedMentions: { parse: [] },
    });
    await interaction.followUp({
      content: entry ? "You are entered in the giveaway. Good luck!" : "You are already entered in this giveaway.",
      ephemeral: true,
    });
  } catch (error) {
    logger.warn({ err: error, giveawayId, userId: interaction.user.id }, "Could not register giveaway entry");
    await interaction.followUp({
      content: "I could not save your entry. Please try again.",
      ephemeral: true,
    });
  }
  return true;
}

async function createWarningInteraction(
  interaction: ChatInputCommandInteraction,
  actor: GuildMember,
  target: GuildMember,
  description: string,
): Promise<void> {
  const requestId = interaction.id;
  const pending: PendingWarning = {
    guildId: target.guild.id,
    requesterId: actor.id,
    targetId: target.id,
    description: description.slice(0, 1000),
    expiresAt: Date.now() + 5 * 60 * 1000,
  };
  pendingWarnings.set(requestId, pending);
  await interaction.reply({
    embeds: [warningPromptEmbed(target.guild, target, pending)],
    components: warningComponents(requestId, pending),
  });
}

async function handleWarnInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.reply({ content: "I could not find that server member.", ephemeral: true });
    return;
  }
  if (!canModerate(actor)) {
    await interaction.reply({ content: "You do not have an authorized moderation role.", ephemeral: true });
    return;
  }
  if (!hierarchyAllowsAction(actor, target)) {
    await interaction.reply({ content: "You cannot warn yourself or a member with an equal or higher role.", ephemeral: true });
    return;
  }
  await createWarningInteraction(
    interaction,
    actor,
    target,
    interaction.options.getString("description") ?? "",
  );
}

async function handleWarningsInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.reply({ content: "I could not find that server member.", ephemeral: true });
    return;
  }
  if (!canModerate(actor)) {
    await interaction.reply({ content: "You do not have an authorized moderation role.", ephemeral: true });
    return;
  }
  await interaction.reply({
    embeds: [warningListEmbed(target)],
    components: warningListComponents(target),
  });
  await logCommand(interaction.guild, interaction.user.id, `/warnings user=${target.id}`);
}

function usageEmbed(command: "mute" | "ban"): EmbedBuilder {
  return winterEmbed(WINTER_COLORS.cranberry)
    .setAuthor({ name: "❄️ MODERATION • QUICK GUIDE" })
    .setTitle(winterTitle(command === "ban" ? "🔨" : "⏳", `${command.toUpperCase()} command`))
    .setDescription(
      command === "mute"
        ? "Use the command with a member, duration, and reason."
        : "Use the command with a member and reason.",
    )
    .addFields({
      name: "📝 Usage",
      value: command === "mute" ? "`?mute @user 30m reason`" : "`?ban @user reason`",
      inline: false,
    });
}

function pruneBanUsage(actor: GuildMember): number[] {
  const key = warningKey(actor.guild.id, actor.id);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const recent = (banUsage[key] ?? []).filter((timestamp) => timestamp > cutoff);
  banUsage[key] = recent;
  return recent;
}

function banCooldownMessage(actor: GuildMember): string | null {
  if (isBanOwner(actor)) return null;
  const recent = pruneBanUsage(actor);
  if (recent.length < 2) return null;
  const nextAvailableAt = Math.min(...recent) + 24 * 60 * 60 * 1000;
  return `You have reached the limit of 2 bans per 24 hours. You can ban again <t:${Math.floor(nextAvailableAt / 1000)}:R>.`;
}

async function recordBanUsage(actor: GuildMember): Promise<void> {
  if (isBanOwner(actor)) return;
  const key = warningKey(actor.guild.id, actor.id);
  pruneBanUsage(actor);
  banUsage[key] = [...(banUsage[key] ?? []), Date.now()];
  await persistBanUsage();
}

async function deleteUserMessages(guild: Guild, userId: string): Promise<void> {
  let deleted = 0;
  for (const channel of guild.channels.cache.values()) {
    if (!channel.isTextBased() || !channel.viewable) continue;
    let before: string | undefined;
    try {
      while (true) {
        const messages = await channel.messages.fetch({
          limit: 100,
          ...(before ? { before } : {}),
        });
        if (messages.size === 0) break;
        for (const message of messages.values()) {
          if (message.author.id !== userId) continue;
          try {
            await message.delete();
            deleted += 1;
          } catch (error) {
            logger.warn({ err: error, guildId: guild.id, channelId: channel.id, messageId: message.id }, "Could not delete banned user's Discord message");
          }
        }
        if (messages.size < 100) break;
        const oldestMessage = messages.last();
        if (!oldestMessage) break;
        before = oldestMessage.id;
      }
    } catch (error) {
      logger.warn({ err: error, guildId: guild.id, channelId: channel.id }, "Could not scan channel while deleting banned user's messages");
    }
  }
  logger.info({ guildId: guild.id, userId, deleted }, "Finished deleting banned user's Discord messages");
}

async function resolveBannedUser(guild: Guild, identifier: string): Promise<{ id: string; tag: string } | null> {
  const directId = extractUserId(identifier);
  if (directId) {
    try {
      const ban = await guild.bans.fetch(directId);
      return { id: ban.user.id, tag: ban.user.tag };
    } catch {
      return null;
    }
  }
  const bans = await guild.bans.fetch();
  const normalized = identifier.trim().toLowerCase();
  const found = bans.find(
    (ban) =>
      ban.user.tag.toLowerCase() === normalized ||
      ban.user.username.toLowerCase() === normalized ||
      (ban.user.globalName?.toLowerCase() ?? "") === normalized,
  );
  return found ? { id: found.user.id, tag: found.user.tag } : null;
}

async function handleBan(
  actor: GuildMember,
  target: GuildMember,
  reason: string,
): Promise<string> {
  const cooldown = banCooldownMessage(actor);
  if (cooldown) return cooldown;
  if (!hierarchyAllowsAction(actor, target)) {
    return "You cannot ban yourself or a member with an equal or higher role.";
  }
  if (target.id === target.guild.ownerId) {
    return "The server owner cannot be banned by the bot.";
  }
  if (!target.bannable) {
    return "I cannot ban that member. Move my bot role above the target member's highest role.";
  }
  try {
    await target.ban({ reason, deleteMessageSeconds: 7 * 24 * 60 * 60 });
    await recordBanUsage(actor);
    const appealDelivery = await sendAppealDm(target, "ban", reason);
    void deleteUserMessages(target.guild, target.id).catch((error: unknown) => {
      logger.error({ err: error, guildId: target.guild.id, userId: target.id }, "Banned user's message deletion failed");
    });
    return `Banned <@${target.id}>. Reason: **${reason}**${appealDeliverySummary(appealDelivery)}`;
  } catch (error) {
    logger.warn({ err: error, guildId: target.guild.id, userId: target.id }, "Discord ban failed");
    return "I could not ban that member. Check my Ban Members permission and role hierarchy.";
  }
}

async function handleBanInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.reply({ content: "I could not find that server member.", ephemeral: true });
    return;
  }
  if (!canBan(actor)) {
    await interaction.reply({ content: "Only Leaders, Executives, the Co-owner, or the configured ban owner can use ban.", ephemeral: true });
    return;
  }
  const reason = interaction.options.getString("reason", true);
  const result = await handleBan(actor, target, reason);
  await interaction.reply({ content: result });
  if (result.startsWith("Banned ")) {
    await logModerationAction(interaction.guild, BAN_LOG_CHANNEL_ID, "Member banned", [
      { name: "Member", value: `<@${target.id}> (${target.id})` },
      { name: "Banned by", value: `<@${interaction.user.id}> (${interaction.user.id})` },
      { name: "Reason", value: reason },
    ]);
  }
}

async function handleUnbanInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  if (!actor) {
    await interaction.reply({ content: "I could not find your server member profile.", ephemeral: true });
    return;
  }
  if (!canBan(actor)) {
    await interaction.reply({ content: "Only Leaders, Executives, the Co-owner, or the configured ban owner can use unban.", ephemeral: true });
    return;
  }
  const identifier = interaction.options.getString("user", true);
  const bannedUser = await resolveBannedUser(interaction.guild, identifier);
  if (!bannedUser) {
    await interaction.reply({ content: "I could not find a banned player by that ID or full username.", ephemeral: true });
    return;
  }
  const reason = interaction.options.getString("reason", true);
  try {
    await interaction.guild.members.unban(bannedUser.id, reason);
  } catch (error) {
    logger.warn({ err: error, guildId: interaction.guild.id, userId: bannedUser.id }, "Discord unban failed");
    await interaction.reply({ content: "I could not unban that player. Check my Ban Members permission.", ephemeral: true });
    return;
  }
  await logModerationAction(
    interaction.guild,
    BAN_LOG_CHANNEL_ID,
    "Member unbanned",
    [
      { name: "Member", value: `${bannedUser.tag} (${bannedUser.id})` },
      { name: "Unbanned by", value: `<@${interaction.user.id}> (${interaction.user.id})` },
      { name: "Reason", value: reason },
    ],
    0x57f287,
  );
  await interaction.reply({ content: `Unbanned **${bannedUser.tag}**. Reason: **${reason}**` });
}

async function createPromotionInteraction(
  interaction: ChatInputCommandInteraction,
  actor: GuildMember,
  target: GuildMember,
  reason: string,
  action: "promote" | "demote",
): Promise<void> {
  const availableRoles =
    action === "promote"
      ? availablePromotionRoles(target.guild, actor, target)
      : availableDemotionRoles(target.guild, actor, target);
  if (availableRoles.length === 0) {
    await interaction.reply({
      embeds: [noRolesEmbed(action)],
      ephemeral: true,
    });
    return;
  }

  const requestId = interaction.id;
  const customId = `${PROMOTION_SELECT_PREFIX}${requestId}`;
  pendingPromotions.set(customId, {
    guildId: target.guild.id,
    requesterId: actor.id,
    targetId: target.id,
    reason,
    action,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  await interaction.reply({
    content:
      action === "promote"
        ? "Choose the new role from the role table below. It will replace the member's current managed role. This selection expires in 5 minutes."
        : "Choose the lower role from the role table below. It will replace the member's current managed role. This selection expires in 5 minutes.",
    ...promotionPayload(target.guild, actor, target, reason, requestId, action),
  });
}

async function handlePromoteInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.reply({ content: "I could not find that server member.", ephemeral: true });
    return;
  }
  if (!canPromote(actor)) {
    await interaction.reply({ content: "Only the server owner, Leaders, Executives, and the Co-owner can use promote.", ephemeral: true });
    return;
  }
  if (!hierarchyAllowsAction(actor, target)) {
    await interaction.reply({ content: "You cannot promote yourself or a member with an equal or higher role.", ephemeral: true });
    return;
  }
  await createPromotionInteraction(
    interaction,
    actor,
    target,
    interaction.options.getString("reason", true),
    "promote",
  );
}

async function handleDemoteInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const targetUser = interaction.options.getUser("user", true);
  const target = await fetchMember(interaction.guild, targetUser.id);
  if (!actor || !target) {
    await interaction.reply({ content: "I could not find that server member.", ephemeral: true });
    return;
  }
  if (!canPromote(actor)) {
    await interaction.reply({ content: "Only the server owner, Leaders, Executives, and the Co-owner can use demote.", ephemeral: true });
    return;
  }
  if (!hierarchyAllowsAction(actor, target)) {
    await interaction.reply({ content: "You cannot demote yourself or a member with an equal or higher role.", ephemeral: true });
    return;
  }
  await createPromotionInteraction(
    interaction,
    actor,
    target,
    interaction.options.getString("reason") ?? "Demotion requested",
    "demote",
  );
}

async function handlePromotionSelection(interaction: Interaction): Promise<void> {
  if (!interaction.isStringSelectMenu() || !interaction.customId.startsWith(PROMOTION_SELECT_PREFIX)) {
    return;
  }
  const pending = pendingPromotions.get(interaction.customId);
  if (!pending || pending.expiresAt < Date.now()) {
    pendingPromotions.delete(interaction.customId);
    await interaction.reply({ content: "This promotion selection has expired. Run `?promote` again.", ephemeral: true });
    return;
  }
  if (!interaction.guild || interaction.guild.id !== pending.guildId || interaction.user.id !== pending.requesterId) {
    await interaction.reply({ content: "Only the moderator who started this promotion can choose the role.", ephemeral: true });
    return;
  }

  const actor = await fetchMember(interaction.guild, interaction.user.id);
  const target = await fetchMember(interaction.guild, pending.targetId);
  const role = interaction.guild.roles.cache.get(interaction.values[0]);
  if (!actor || !target || !role || !canPromote(actor) || !hierarchyAllowsAction(actor, target)) {
    await interaction.reply({ content: "The promotion can no longer be completed because the member or permissions changed.", ephemeral: true });
    return;
  }

  const candidates =
    pending.action === "promote"
      ? availablePromotionRoles(interaction.guild, actor, target)
      : availableDemotionRoles(interaction.guild, actor, target);
  const manageable = candidates.some((candidate) => candidate.id === role.id);
  if (!manageable) {
    await interaction.reply({ content: "That role is no longer available for this promotion.", ephemeral: true });
    return;
  }
  const previousRoles = currentPromotionRoles(target, role.id);
  try {
    await target.roles.add(role, pending.reason);
    for (const previousRole of previousRoles) {
      await target.roles.remove(previousRole, pending.reason);
    }
    pendingPromotions.delete(interaction.customId);
    const actionLabel = pending.action === "promote" ? "Promoted" : "Assigned lower role to";
    await interaction.update({
      content: `${actionLabel} <@${target.id}>: <@&${role.id}>. Removed previous managed role${previousRoles.length === 1 ? ` <@&${previousRoles[0]?.id}>` : `s (${previousRoles.length})`}. Reason: **${pending.reason}**`,
      embeds: [],
      components: [],
    });
    await logCommand(
      interaction.guild,
      interaction.user.id,
      `/${pending.action} user=${target.id} role=${role.id}`,
    );
  } catch (error) {
    logger.warn(
      { err: error, guildId: interaction.guild.id, roleId: role.id, previousRoleIds: previousRoles.map((previousRole) => previousRole.id) },
      "Discord promotion role replacement failed",
    );
    await interaction.reply({ content: "I could not replace the member's previous role. Check my Manage Roles permission and role hierarchy.", ephemeral: true });
  }
}

async function handlePromotionCancel(interaction: Interaction): Promise<void> {
  if (!interaction.isButton() || !interaction.customId.startsWith(PROMOTION_CANCEL_PREFIX)) {
    return;
  }
  const selectId = `${PROMOTION_SELECT_PREFIX}${interaction.customId.slice(PROMOTION_CANCEL_PREFIX.length)}`;
  const pending = pendingPromotions.get(selectId);
  if (!pending || pending.expiresAt < Date.now()) {
    pendingPromotions.delete(selectId);
    await interaction.reply({ content: "This promotion selection has expired.", ephemeral: true });
    return;
  }
  if (!interaction.guild || interaction.guild.id !== pending.guildId || interaction.user.id !== pending.requesterId) {
    await interaction.reply({ content: "Only the moderator who started this promotion can cancel it.", ephemeral: true });
    return;
  }
  pendingPromotions.delete(selectId);
  await interaction.update({
    content: "Promotion/demotion cancelled.",
    embeds: [],
    components: [],
  });
}

async function handleWarningDeletionComponent(interaction: Interaction): Promise<boolean> {
  if (!interaction.isButton() && !interaction.isStringSelectMenu()) return false;
  const { customId } = interaction;
  const prefix = customId.startsWith(WARNING_DELETE_SELECT_PREFIX)
    ? WARNING_DELETE_SELECT_PREFIX
    : customId.startsWith(WARNING_DELETE_CANCEL_PREFIX)
      ? WARNING_DELETE_CANCEL_PREFIX
      : customId.startsWith(WARNING_DELETE_PREFIX)
        ? WARNING_DELETE_PREFIX
        : null;
  if (!prefix || !interaction.guild) return false;

  const [guildId, targetId] = customId.slice(prefix.length).split(":");
  if (!guildId || !targetId || guildId !== interaction.guild.id) {
    await interaction.reply({ content: "This warning control is no longer valid.", ephemeral: true });
    return true;
  }
  const actor = await fetchMember(interaction.guild, interaction.user.id);
  if (!actor || !canPromote(actor)) {
    await interaction.reply({ content: "Only Leaders and higher can delete warnings.", ephemeral: true });
    return true;
  }
  const target = await fetchMember(interaction.guild, targetId);
  if (!target) {
    await interaction.reply({ content: "I could not find the member from this warning list.", ephemeral: true });
    return true;
  }
  if (actor.id === target.id && prefix !== WARNING_DELETE_CANCEL_PREFIX) {
    await interaction.reply({
      content: "You cannot remove your own warnings.",
      ephemeral: true,
    });
    return true;
  }

  if (prefix === WARNING_DELETE_PREFIX) {
    if (warningsFor(interaction.guild.id, target.id).length === 0) {
      await interaction.reply({ content: "This member has no warnings to delete.", ephemeral: true });
      return true;
    }
    await interaction.update({
      embeds: [warningListEmbed(target)],
      components: warningDeleteComponents(target),
    });
    return true;
  }

  if (prefix === WARNING_DELETE_CANCEL_PREFIX) {
    await interaction.update({
      embeds: [warningListEmbed(target)],
      components: warningListComponents(target),
    });
    return true;
  }

  const warningId = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
  if (!warningId) {
    await interaction.reply({ content: "Choose a warning to delete.", ephemeral: true });
    return true;
  }
  const key = warningKey(interaction.guild.id, target.id);
  const records = warningRecords[key] ?? [];
  const removedWarning = records.find((record) => record.id === warningId);
  if (!removedWarning) {
    await interaction.reply({ content: "That warning no longer exists.", ephemeral: true });
    return true;
  }
  await deleteWarningRecord(warningId);
  warningRecords[key] = records.filter((record) => record.id !== warningId);
  await interaction.update({
    content: `Deleted warning **${warningId}** from <@${target.id}>.`,
    embeds: [warningListEmbed(target)],
    components: warningListComponents(target),
  });
  await logModerationAction(interaction.guild, WARNING_LOG_CHANNEL_ID, "Warning removed", [
    { name: "Member", value: `<@${target.id}> (${target.id})` },
    { name: "Removed by", value: `<@${interaction.user.id}> (${interaction.user.id})` },
    { name: "Warning ID", value: warningId, inline: true },
    { name: "Category", value: warningCategoryLabel(removedWarning.category), inline: true },
    { name: "Reason", value: removedWarning.description },
  ]);
  return true;
}

async function handleWarningComponents(interaction: Interaction): Promise<void> {
  if (!interaction.isButton() && !interaction.isStringSelectMenu()) return;
  if (await handleWarningDeletionComponent(interaction)) return;
  const customId = interaction.customId;
  const isWarningComponent =
    customId.startsWith(WARNING_CATEGORY_PREFIX) ||
    customId.startsWith(WARNING_DESCRIPTION_PREFIX) ||
    customId.startsWith(WARNING_SUBMIT_PREFIX) ||
    customId.startsWith(WARNING_CANCEL_PREFIX);
  if (!isWarningComponent) return;

  const prefix = customId.split(":")[0] + ":";
  const requestId = customId.slice(prefix.length);
  const pending = pendingWarnings.get(requestId);
  if (!pending || pending.expiresAt < Date.now()) {
    pendingWarnings.delete(requestId);
    await interaction.reply({ content: "This warning form has expired. Run `?warn` again.", ephemeral: true });
    return;
  }
  if (!interaction.guild || interaction.guild.id !== pending.guildId || interaction.user.id !== pending.requesterId) {
    await interaction.reply({ content: "Only the moderator who started this warning can use its controls.", ephemeral: true });
    return;
  }
  if (interaction.isButton() && customId.startsWith(WARNING_SUBMIT_PREFIX)) {
    if (!pending.category || !pending.description.trim()) {
      await interaction.reply({ content: "Choose a category and set a description before applying the warning.", ephemeral: true });
      return;
    }
    await interaction.deferUpdate();
    const target = await fetchMember(interaction.guild, pending.targetId);
    if (!target) {
      await interaction.editReply({ content: "I could not find the member from this warning form.", embeds: [], components: [] });
      return;
    }
    const record: WarningRecord = {
      id: `${interaction.guild.id}-${target.id}-${Date.now()}`,
      guildId: interaction.guild.id,
      userId: target.id,
      moderatorId: interaction.user.id,
      category: pending.category,
      description: pending.description.trim(),
      createdAt: Date.now(),
    };
    const key = warningKey(interaction.guild.id, target.id);
    try {
      await persistWarningRecord(record);
    } catch (error) {
      logger.error({ err: error, warningId: record.id }, "Could not persist Discord warning");
      await interaction.followUp({ content: "I could not save this warning. Please try again.", ephemeral: true });
      return;
    }
    warningRecords[key] = [...(warningRecords[key] ?? []), record];
    pendingWarnings.delete(requestId);
    const appealDelivery = await sendAppealDm(target, "warning", record.description, record.id);
    await interaction.editReply({
      content: `Warning added to <@${target.id}>.${appealDeliverySummary(appealDelivery, appealDelivery.status === "dm_failed")}`,
      embeds: [warningListEmbed(target)],
      components: warningListComponents(
        target,
        appealDelivery.status === "dm_failed" ? appealDelivery.appealId : undefined,
      ),
    });
    await logModerationAction(interaction.guild, WARNING_LOG_CHANNEL_ID, "Warning issued", [
      { name: "Member", value: `<@${target.id}> (${target.id})` },
      { name: "Issued by", value: `<@${interaction.user.id}> (${interaction.user.id})` },
      { name: "Category", value: warningCategoryLabel(record.category), inline: true },
      { name: "Reason", value: record.description },
    ]);
    return;
  }

  const target = await fetchMember(interaction.guild, pending.targetId);
  if (!target) {
    await interaction.reply({ content: "I could not find the member from this warning form.", ephemeral: true });
    return;
  }

  if (interaction.isStringSelectMenu() && customId.startsWith(WARNING_CATEGORY_PREFIX)) {
    const category = parseWarningCategory(interaction.values[0]);
    if (!category) {
      await interaction.reply({ content: "Choose a valid warning category.", ephemeral: true });
      return;
    }
    pending.category = category;
    await interaction.update({
      embeds: [warningPromptEmbed(interaction.guild, target, pending)],
      components: warningComponents(requestId, pending),
    });
    return;
  }

  if (interaction.isButton() && customId.startsWith(WARNING_DESCRIPTION_PREFIX)) {
    const modal = new ModalBuilder()
      .setCustomId(`warning-modal:${requestId}`)
      .setTitle("Warning description");
    const descriptionInput = new TextInputBuilder()
      .setCustomId("warning-description-input")
      .setLabel("What happened?")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000)
      .setValue(pending.description.slice(0, 1000));
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(descriptionInput));
    await interaction.showModal(modal);
    return;
  }

  if (interaction.isButton() && customId.startsWith(WARNING_CANCEL_PREFIX)) {
    pendingWarnings.delete(requestId);
    await interaction.update({ content: "Warning cancelled.", embeds: [], components: [] });
    return;
  }

}

async function handleWarningModal(interaction: Interaction): Promise<void> {
  if (!interaction.isModalSubmit() || !interaction.customId.startsWith("warning-modal:")) return;
  const requestId = interaction.customId.slice("warning-modal:".length);
  const pending = pendingWarnings.get(requestId);
  if (!pending || pending.expiresAt < Date.now()) {
    pendingWarnings.delete(requestId);
    await interaction.reply({ content: "This warning form has expired. Run `?warn` again.", ephemeral: true });
    return;
  }
  if (!interaction.guild || interaction.guild.id !== pending.guildId || interaction.user.id !== pending.requesterId) {
    await interaction.reply({ content: "Only the moderator who started this warning can edit it.", ephemeral: true });
    return;
  }
  pending.description = interaction.fields.getTextInputValue("warning-description-input").trim().slice(0, 1000);
  await interaction.reply({ content: "Description saved. Choose a category and click Apply warning.", ephemeral: true });
}

async function handleAppealModal(interaction: Interaction): Promise<void> {
  if (!interaction.isModalSubmit() || !interaction.customId.startsWith(APPEAL_MODAL_PREFIX)) return;
  const record = appealRecords[interaction.customId.slice(APPEAL_MODAL_PREFIX.length)];
  if (!record) {
    await interaction.reply({ content: "This appeal request no longer exists." });
    return;
  }
  if (interaction.user.id !== record.userId) {
    await interaction.reply({ content: "Only the affected member can submit this appeal." });
    return;
  }
  if (record.status !== "pending") {
    await interaction.reply({ content: "This appeal has already been resolved." });
    return;
  }
  if (record.requestMessageId) {
    await interaction.reply({ content: "This appeal has already been sent to the moderation team." });
    return;
  }

  const appealReason = interaction.fields.getTextInputValue("appeal-reason-input").trim();
  if (!appealReason) {
    await interaction.reply({ content: "Enter a reason for your appeal." });
    return;
  }

  await interaction.deferReply();
  try {
    const guild = await interaction.client.guilds.fetch(record.guildId);
    const channel = await guild.channels.fetch(APPEAL_REQUEST_CHANNEL_ID);
    if (!channel || !channel.isTextBased()) {
      await interaction.editReply("The appeal request channel is not available.");
      return;
    }

    record.appealReason = appealReason.slice(0, 1000);
    await persistAppealRecord(record);
    const requestMessage = await channel.send({
      embeds: [
        appealEmbed(
          record,
          "A member submitted an appeal. Only Leaders and higher can accept or reject this request.",
        ),
      ],
      components: [appealRequestButtons(record)],
      allowedMentions: { parse: [] },
    });
    record.requestMessageId = requestMessage.id;
    await persistAppealRecord(record);
    await interaction.editReply("Your appeal and reason were sent to the moderation team.");
  } catch (error) {
    logger.warn(
      { err: error, appealId: record.id, guildId: record.guildId },
      "Could not submit Discord appeal",
    );
    await interaction.editReply("I could not submit your appeal. Please contact the moderation team.");
  }
}

async function handleAppealInteraction(interaction: Interaction): Promise<void> {
  if (!interaction.isButton()) return;
  const { customId } = interaction;
  if (
    !customId.startsWith(APPEAL_OPEN_PREFIX) &&
    !customId.startsWith(APPEAL_RESEND_PREFIX) &&
    !customId.startsWith(APPEAL_ACCEPT_PREFIX) &&
    !customId.startsWith(APPEAL_REJECT_PREFIX)
  ) {
    return;
  }
  const prefix = customId.startsWith(APPEAL_OPEN_PREFIX)
    ? APPEAL_OPEN_PREFIX
    : customId.startsWith(APPEAL_RESEND_PREFIX)
      ? APPEAL_RESEND_PREFIX
      : customId.startsWith(APPEAL_ACCEPT_PREFIX)
        ? APPEAL_ACCEPT_PREFIX
        : APPEAL_REJECT_PREFIX;
  const record = appealRecords[customId.slice(prefix.length)];
  if (!record) {
    await interaction.reply({ content: "This appeal request no longer exists.", ephemeral: true });
    return;
  }

  if (prefix === APPEAL_RESEND_PREFIX) {
    const guild = interaction.guild;
    if (!guild || guild.id !== record.guildId) {
      await interaction.reply({ content: "This appeal can only be resent from its original server.", ephemeral: true });
      return;
    }
    const actor = await fetchMember(guild, interaction.user.id);
    if (!actor || !canModerate(actor)) {
      await interaction.reply({ content: "Only moderators can retry the appeal DM.", ephemeral: true });
      return;
    }
    if (record.status !== "pending") {
      await interaction.reply({ content: `This appeal was already ${record.status}.`, ephemeral: true });
      return;
    }

    await interaction.deferUpdate();
    try {
      const user = await interaction.client.users.fetch(record.userId);
      const delivered = await deliverAppealDm(user, record, guild.name);
      if (!delivered) {
        await interaction.followUp({
          content: "Discord still blocked the DM. Ask the member to allow DMs from server members, then retry.",
          ephemeral: true,
        });
        return;
      }

      await interaction.message.edit({
        content: `Warning added to <@${record.userId}>. The appeal button and moderation reason were sent by DM.`,
        embeds: interaction.message.embeds.map((embed) => embed.toJSON()),
        components: warningListComponentsByIds(record.guildId, record.userId),
      });
      await interaction.followUp({ content: "Appeal DM sent.", ephemeral: true });
    } catch (error) {
      logger.warn({ err: error, appealId: record.id }, "Could not retry Discord appeal DM");
      await interaction.followUp({
        content: "I could not retry the appeal DM. Check the bot logs and the member's DM settings.",
        ephemeral: true,
      });
    }
    return;
  }

  if (prefix === APPEAL_OPEN_PREFIX) {
    if (interaction.user.id !== record.userId) {
      await interaction.reply({ content: "Only the affected member can submit this appeal.", ephemeral: true });
      return;
    }
    if (record.status !== "pending") {
      await interaction.reply({ content: "This appeal has already been resolved.", ephemeral: true });
      return;
    }
    const modal = new ModalBuilder()
      .setCustomId(`${APPEAL_MODAL_PREFIX}${record.id}`)
      .setTitle("Submit an appeal");
    const appealReasonInput = new TextInputBuilder()
      .setCustomId("appeal-reason-input")
      .setLabel("Why are you appealing?")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000);
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(appealReasonInput));
    await interaction.showModal(modal);
    return;
  }

  const guild = interaction.guild;
  if (!guild || guild.id !== record.guildId) {
    await interaction.reply({ content: "This appeal decision must be made in the original server.", ephemeral: true });
    return;
  }
  if (interaction.user.id === record.userId) {
    await interaction.reply({
      content: "You cannot decide your own appeal.",
      ephemeral: true,
    });
    return;
  }
  if (interaction.channelId !== APPEAL_REQUEST_CHANNEL_ID) {
    await interaction.reply({ content: "Appeals can only be resolved in the configured appeal channel.", ephemeral: true });
    return;
  }
  const actor = await fetchMember(guild, interaction.user.id);
  if (!actor || !canPromote(actor)) {
    await interaction.reply({ content: "Only Leaders and higher can accept or reject appeals.", ephemeral: true });
    return;
  }
  if (record.status !== "pending") {
    await interaction.reply({ content: `This appeal was already ${record.status}.`, ephemeral: true });
    return;
  }
  if (prefix === APPEAL_REJECT_PREFIX) {
    record.status = "rejected";
    await persistAppealRecord(record);
    await interaction.update({
      embeds: [appealEmbed(record, "This appeal was rejected.")],
      components: [],
    });
    return;
  }

  let removedWarning: WarningRecord | undefined;
  try {
    if (record.action === "ban") {
      await guild.members.unban(record.userId, `Appeal accepted by ${actor.user.tag}`);
    } else if (record.action === "mute") {
      const member = await fetchMember(guild, record.userId);
      if (!member) throw new Error("The muted member is no longer in the server.");
      await member.timeout(null, "Appeal accepted");
    } else {
      if (!record.warningId) throw new Error("This warning appeal has no warning ID.");
      const key = warningKey(guild.id, record.userId);
      const warnings = warningRecords[key] ?? [];
      removedWarning = warnings.find((warning) => warning.id === record.warningId);
      await deleteWarningRecord(record.warningId);
      warningRecords[key] = warnings.filter((warning) => warning.id !== record.warningId);
    }
    record.status = "accepted";
    await persistAppealRecord(record);
    await interaction.update({
      embeds: [appealEmbed(record, `Appeal accepted. The ${appealActionLabel(record.action).toLowerCase()} was removed.`)],
      components: [],
    });
    if (record.action === "warning" && removedWarning) {
      await logModerationAction(guild, WARNING_LOG_CHANNEL_ID, "Warning removed after accepted appeal", [
        { name: "Member", value: `<@${record.userId}> (${record.userId})` },
        { name: "Appeal accepted by", value: `<@${actor.id}> (${actor.id})` },
        { name: "Warning ID", value: removedWarning.id, inline: true },
        { name: "Category", value: warningCategoryLabel(removedWarning.category), inline: true },
        { name: "Reason", value: removedWarning.description },
        { name: "Member's appeal", value: record.appealReason ?? "—" },
      ]);
    } else if (record.action === "ban") {
      await logModerationAction(
        guild,
        BAN_LOG_CHANNEL_ID,
        "Ban appeal accepted — member unbanned",
        [
          { name: "Member ID", value: record.userId },
          { name: "Unbanned by", value: `<@${actor.id}> (${actor.id})` },
          { name: "Original ban reason", value: record.reason },
          { name: "Member's appeal", value: record.appealReason ?? "—" },
        ],
        0x57f287,
      );
    }
    try {
      const user = await interaction.client.users.fetch(record.userId);
      await user.send(`Your ${appealActionLabel(record.action).toLowerCase()} appeal was accepted. The action was removed.`);
    } catch (error) {
      logger.warn({ err: error, userId: record.userId }, "Could not notify Discord user about accepted appeal");
    }
  } catch (error) {
    logger.warn({ err: error, appealId: record.id }, "Could not apply accepted Discord appeal");
    await interaction.reply({ content: "I could not apply this appeal. Check the bot permissions and member status.", ephemeral: true });
  }
}

async function handlePrefixCommand(message: Message): Promise<void> {
  if (!message.guild || !message.member || message.author.bot || !message.content.startsWith(PREFIX)) {
    return;
  }

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift()?.toLowerCase();
  if (!command) return;

  if (command === "roles") {
    await message.reply({ embeds: rolesEmbeds(message.guild) });
    return;
  }

  if (command === "serverinfo") {
    await message.reply({ embeds: [serverInfoEmbed(message.guild)] });
    await logCommand(message.guild, message.author.id, "?serverinfo");
    return;
  }

  if (command === "membercount") {
    await message.reply({ embeds: [memberCountEmbed(message.guild)] });
    return;
  }

  if (command === "announce") {
    if (!canPromote(message.member)) {
      await message.reply("Only Leaders and higher can post announcements.");
      return;
    }

    const channelToken = args.shift();
    const channelMention = channelToken?.match(/^<#(\d+)>$/);
    const channelId =
      channelMention?.[1] ?? (channelToken && /^\d+$/.test(channelToken) ? channelToken : null);
    const channel = channelId ? message.guild.channels.cache.get(channelId) : null;
    const text = args.join(" ").trim();

    if (
      !channel ||
      (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)
    ) {
      await message.reply("Usage: `?announce #channel <text>` — choose a text or announcement channel.");
      return;
    }
    if (!text || text.length > 2000) {
      await message.reply("Enter announcement text of 1–2000 characters.");
      return;
    }

    try {
      await channel.send({ content: text, allowedMentions: { parse: ["users"] } });
    } catch (error) {
      logger.warn(
        { err: error, guildId: message.guild.id, channelId: channel.id },
        "Discord announcement could not be posted",
      );
      await message.reply("I could not post in that channel. Check that I can view it and send messages there.");
      return;
    }
    await logCommand(message.guild, message.author.id, `?announce channel=${channel.id}`);
    await message.reply(`Announcement posted in <#${channel.id}>.`);
    return;
  }

  if (command === "afk") {
    if (!canModerate(message.member)) {
      await message.reply("You do not have an authorized role for this command.");
      return;
    }
    const reason = args.join(" ").trim();
    if (!reason) {
      await message.reply("Usage: `?afk <reason>`");
      return;
    }
    await message.reply(await setAfk(message.member, reason));
    return;
  }

  if (command === "8ball") {
    const question = args.join(" ").trim();
    if (!question) {
      await message.reply("Usage: `?8ball <question>`");
      return;
    }
    await message.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0x5865f2)
          .setTitle("8-ball")
          .addFields(
            { name: "Question", value: question.slice(0, 1024), inline: false },
            { name: "Answer", value: eightBallAnswer(), inline: false },
          ),
      ],
    });
    return;
  }

  if (command === "mute") {
    if (!canModerate(message.member)) {
      await message.reply("You do not have an authorized moderation role.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    const duration = args.shift();
    const reason = args.join(" ").trim();
    if (!targetId || !duration || !reason) {
      await message.reply({ embeds: [usageEmbed("mute")] });
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    const result = await handleMute(message.member, target, duration, reason);
    await message.reply(result);
    if (result.startsWith("Muted ")) {
      await logCommand(message.guild, message.author.id, `?mute user=${target.id}`);
    }
    return;
  }

  if (command === "whois") {
    if (!canModerate(message.member)) {
      await message.reply("You do not have an authorized moderation role.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    if (!targetId) {
      await message.reply("Usage: `?whois <@user>`");
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    await message.reply({ embeds: [userInfoEmbed(target)] });
    await logCommand(message.guild, message.author.id, `?whois user=${target.id}`);
    return;
  }

  if (command === "messages") {
    if (!canModerate(message.member)) {
      await message.reply("You do not have an authorized moderation role.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    if (!targetId) {
      await message.reply("Usage: `?messages <@user>`");
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }

    try {
      const result = await countUserMessages(message.guild.id, target.id);
      await message.reply({ embeds: [messagesEmbed(target, result)] });
      await logCommand(message.guild, message.author.id, `?messages user=${target.id}`);
    } catch (error) {
      logger.warn(
        { err: error, guildId: message.guild.id, userId: target.id },
        "Discord message statistics lookup failed",
      );
      await message.reply("I could not load this member's message statistics. Please try again.");
    }
    return;
  }

  if (command === "checkquota") {
    if (!canAdministrate(message.member)) {
      await message.reply("Only Management and higher can check staff quotas.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    if (!targetId) {
      await message.reply("Usage: `?checkquota @user`");
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    try {
      const snapshot = await getStaffQuotaSnapshot(message.guild, target);
      await message.reply({ embeds: [staffQuotaEmbed(target, snapshot)] });
      await logCommand(message.guild, message.author.id, `?checkquota user=${target.id}`);
    } catch (error) {
      const text = error instanceof Error ? error.message : "Quota lookup failed.";
      await message.reply(text);
    }
    return;
  }

  if (command === "warn") {
    if (!canModerate(message.member)) {
      await message.reply("You do not have an authorized moderation role.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    if (!targetId) {
      await message.reply("Usage: `?warn <@user> [description]`");
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    if (!hierarchyAllowsAction(message.member, target)) {
      await message.reply("You cannot warn yourself or a member with an equal or higher role.");
      return;
    }
    const requestId = message.id;
    const pending: PendingWarning = {
      guildId: message.guild.id,
      requesterId: message.member.id,
      targetId: target.id,
      description: args.join(" ").trim().slice(0, 1000),
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    pendingWarnings.set(requestId, pending);
    await message.reply({
      embeds: [warningPromptEmbed(message.guild, target, pending)],
      components: warningComponents(requestId, pending),
    });
    return;
  }

  if (command === "warnings") {
    if (!canModerate(message.member)) {
      await message.reply("You do not have an authorized moderation role.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    if (!targetId) {
      await message.reply("Usage: `?warnings <@user>`");
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    await message.reply({
      embeds: [warningListEmbed(target)],
      components: warningListComponents(target),
    });
    await logCommand(message.guild, message.author.id, `?warnings user=${target.id}`);
    return;
  }

  if (command === "ban") {
    if (!canBan(message.member)) {
      await message.reply("Only Leaders, Executives, the Co-owner, or the configured ban owner can use ban.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    const reason = args.join(" ").trim();
    if (!targetId || !reason) {
      await message.reply({ embeds: [usageEmbed("ban")] });
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    const result = await handleBan(message.member, target, reason);
    await message.reply(result);
    if (result.startsWith("Banned ")) {
      await logModerationAction(message.guild, BAN_LOG_CHANNEL_ID, "Member banned", [
        { name: "Member", value: `<@${target.id}> (${target.id})` },
        { name: "Banned by", value: `<@${message.author.id}> (${message.author.id})` },
        { name: "Reason", value: reason },
      ]);
    }
    return;
  }

  if (command === "unban") {
    if (!canBan(message.member)) {
      await message.reply("Only Leaders, Executives, the Co-owner, or the configured ban owner can use unban.");
      return;
    }
    const raw = args.join(" ").trim();
    if (!raw) {
      await message.reply("Usage: `?unban <user ID or full username> <reason>`");
      return;
    }

    let identifier = args[0] ?? "";
    let reason = args.slice(1).join(" ").trim();
    const directId = extractUserId(identifier);
    if (!directId) {
      const bans = await message.guild.bans.fetch();
      const normalizedRaw = raw.toLowerCase();
      const candidateNames: string[] = [];
      for (const ban of bans.values()) {
        candidateNames.push(ban.user.tag, ban.user.username);
        if (ban.user.globalName) candidateNames.push(ban.user.globalName);
      }
      const matches = candidateNames
        .filter((name) => normalizedRaw === name.toLowerCase() || normalizedRaw.startsWith(`${name.toLowerCase()} `))
        .sort((left, right) => right.length - left.length);
      const matchedName = matches[0];
      if (matchedName) {
        identifier = matchedName;
        reason = raw.slice(matchedName.length).trim();
      }
    }
    if (!reason) {
      await message.reply("Usage: `?unban <user ID or full username> <reason>`");
      return;
    }
    const bannedUser = await resolveBannedUser(message.guild, identifier);
    if (!bannedUser) {
      await message.reply("I could not find a banned player by that ID or full username.");
      return;
    }
    try {
      await message.guild.members.unban(bannedUser.id, reason);
    } catch (error) {
      logger.warn({ err: error, guildId: message.guild.id, userId: bannedUser.id }, "Discord unban failed");
      await message.reply("I could not unban that player. Check my Ban Members permission.");
      return;
    }
    await logModerationAction(
      message.guild,
      BAN_LOG_CHANNEL_ID,
      "Member unbanned",
      [
        { name: "Member", value: `${bannedUser.tag} (${bannedUser.id})` },
        { name: "Unbanned by", value: `<@${message.author.id}> (${message.author.id})` },
        { name: "Reason", value: reason },
      ],
      0x57f287,
    );
    await message.reply(`Unbanned **${bannedUser.tag}**. Reason: **${reason}**`);
    return;
  }

  if (command === "unmute" || command === "unute") {
    if (!canAdministrate(message.member)) {
      await message.reply("Only Administrators and higher can use unmute.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    const reason = args.join(" ").trim();
    if (!targetId || !reason) {
      await message.reply("Usage: `?unute <@user> <reason>`");
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    const result = await handleUnmute(message.member, target, reason);
    await message.reply(result);
    if (result.startsWith("Unmuted ")) {
      await logCommand(message.guild, message.author.id, `?${command} user=${target.id}`);
    }
    return;
  }

  if (command === "promote") {
    if (!canPromote(message.member)) {
      await message.reply("Only the server owner, Leaders, Executives, and the Co-owner can use promote.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    const reason = args.join(" ").trim();
    if (!targetId || !reason) {
      await message.reply("Usage: `?promote <@user> <reason>`");
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    if (!hierarchyAllowsAction(message.member, target)) {
      await message.reply("You cannot promote yourself or a member with an equal or higher role.");
      return;
    }
    if (availablePromotionRoles(message.guild, message.member, target).length === 0) {
      await message.reply({ embeds: [noRolesEmbed("promote")] });
      return;
    }
    const requestId = message.id;
    const customId = `${PROMOTION_SELECT_PREFIX}${requestId}`;
    pendingPromotions.set(customId, {
      guildId: message.guild.id,
      requesterId: message.member.id,
      targetId: target.id,
      reason,
      action: "promote",
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    await message.reply({
      content: "Choose the new role from the role table below. It will replace the member's current managed role. This selection expires in 5 minutes.",
      ...promotionPayload(message.guild, message.member, target, reason, requestId, "promote"),
    });
    return;
  }

  if (command === "demote") {
    if (!canPromote(message.member)) {
      await message.reply("Only the server owner, Leaders, Executives, and the Co-owner can use demote.");
      return;
    }
    const targetToken = args.shift();
    const targetId = targetToken ? extractUserId(targetToken) : null;
    const reason = args.join(" ").trim() || "Demotion requested";
    if (!targetId) {
      await message.reply("Usage: `?demote <@user> [reason]`");
      return;
    }
    const target = await fetchMember(message.guild, targetId);
    if (!target) {
      await message.reply("I could not find that server member.");
      return;
    }
    if (!hierarchyAllowsAction(message.member, target)) {
      await message.reply("You cannot demote yourself or a member with an equal or higher role.");
      return;
    }
    if (availableDemotionRoles(message.guild, message.member, target).length === 0) {
      await message.reply({ embeds: [noRolesEmbed("demote")] });
      return;
    }
    const requestId = message.id;
    const customId = `${PROMOTION_SELECT_PREFIX}${requestId}`;
    pendingPromotions.set(customId, {
      guildId: message.guild.id,
      requesterId: message.member.id,
      targetId: target.id,
      reason,
      action: "demote",
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    await message.reply({
      content: "Choose the lower role to replace the member's current managed role. This selection expires in 5 minutes.",
      ...promotionPayload(message.guild, message.member, target, reason, requestId, "demote"),
    });
  }
}

async function handleMessage(message: Message): Promise<void> {
  if (!message.guild || message.author.bot) return;

  if (message.member) {
    await clearAfk(message.member);
  }

  const afkMentions = [...message.mentions.users.values()]
    .map((user) => afkRecords[afkKey(message.guild!.id, user.id)])
    .filter((record): record is AfkRecord => Boolean(record));
  if (afkMentions.length > 0) {
    const notices = afkMentions.map(
      (record) => `<@${record.userId}> is currently AFK: **${record.reason}**`,
    );
    await message.reply(notices.join("\n"));
  }

  await handlePrefixCommand(message);
}

async function handleInteraction(interaction: Interaction): Promise<void> {
  if (interaction.isButton()) {
    if (await handleGiveawayButton(interaction)) return;
    if (await handleStaffQuotaWarning(interaction)) return;
    await handlePromotionCancel(interaction);
    await handleWarningComponents(interaction);
    await handleAppealInteraction(interaction);
    return;
  }
  if (interaction.isModalSubmit()) {
    if (interaction.customId.startsWith(APPEAL_MODAL_PREFIX)) {
      await handleAppealModal(interaction);
    } else if (interaction.customId.startsWith(STAFF_QUOTA_WARNING_MODAL_PREFIX)) {
      await handleStaffQuotaWarningModal(interaction);
    } else {
      await handleWarningModal(interaction);
    }
    return;
  }
  if (interaction.isStringSelectMenu()) {
    if (interaction.customId.startsWith(PROMOTION_SELECT_PREFIX)) {
      await handlePromotionSelection(interaction);
    } else {
      await handleWarningComponents(interaction);
    }
    return;
  }
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "mute") {
    await handleMuteInteraction(interaction);
  } else if (interaction.commandName === "afk") {
    await handleAfkInteraction(interaction);
  } else if (interaction.commandName === "8ball") {
    await handleEightBallInteraction(interaction);
  } else if (interaction.commandName === "unmute") {
    await handleUnmuteInteraction(interaction);
  } else if (interaction.commandName === "promote") {
    await handlePromoteInteraction(interaction);
  } else if (interaction.commandName === "demote") {
    await handleDemoteInteraction(interaction);
  } else if (interaction.commandName === "whois") {
    await handleWhoisInteraction(interaction);
  } else if (interaction.commandName === "messages") {
    await handleMessagesInteraction(interaction);
  } else if (interaction.commandName === "quota-check") {
    await handleQuotaCheckInteraction(interaction);
  } else if (interaction.commandName === "roles") {
    await handleRolesInteraction(interaction);
  } else if (interaction.commandName === "serverinfo") {
    await handleServerInfoInteraction(interaction);
  } else if (interaction.commandName === "membercount") {
    await handleMemberCountInteraction(interaction);
  } else if (interaction.commandName === "announce") {
    await handleAnnounceInteraction(interaction);
  } else if (interaction.commandName === "giveaway") {
    await handleGiveawayInteraction(interaction);
  } else if (interaction.commandName === "warn") {
    await handleWarnInteraction(interaction);
  } else if (interaction.commandName === "warnings") {
    await handleWarningsInteraction(interaction);
  } else if (interaction.commandName === "ban") {
    await handleBanInteraction(interaction);
  } else if (interaction.commandName === "unban") {
    await handleUnbanInteraction(interaction);
  }
}

export async function startDiscordBot(): Promise<void> {
  if (process.env.NODE_ENV !== "production" && process.env.DISCORD_DEV_BOT_ENABLED !== "true") {
    logger.info(
      "Discord bot connection skipped in development to prevent duplicate command handling. Set DISCORD_DEV_BOT_ENABLED=true only when production is stopped.",
    );
    return;
  }

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) {
    logger.warn("DISCORD_BOT_TOKEN is not configured; Discord bot is disabled.");
    return;
  }

  await loadAfkRecords();
  await loadModerationRecords();
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  client.once(Events.ClientReady, async (readyClient) => {
    try {
      await readyClient.application.commands.set([]);
      const guildRegistrationResults = await Promise.allSettled(
        readyClient.guilds.cache.map(async (guild) => {
          await guild.commands.set(slashCommands);
          return guild.id;
        }),
      );
      const registeredGuilds = guildRegistrationResults
        .filter((result): result is PromiseFulfilledResult<string> => result.status === "fulfilled")
        .map((result) => result.value);
      const failedGuilds = guildRegistrationResults.filter((result) => result.status === "rejected").length;
      readyClient.user.setActivity("server moderation", { type: ActivityType.Watching });
      void finalizeDueGiveaways(readyClient).catch((error: unknown) => {
        logger.error({ err: error }, "Could not check for due Discord giveaways");
      });
      startStaffQuotaAutomation(readyClient, {
        messageCounts: staffQuotaMessageCounts,
        sendReview: sendStaffQuotaReview,
      });
      const giveawayTimer = setInterval(() => {
        void finalizeDueGiveaways(readyClient).catch((error: unknown) => {
          logger.error({ err: error }, "Could not check for due Discord giveaways");
        });
      }, 15_000);
      giveawayTimer.unref();
      logger.info(
        {
          tag: readyClient.user.tag,
          commandCount: slashCommands.length,
          registeredGuilds,
          failedGuilds,
          globalCommandsCleared: true,
        },
        "Discord bot is online and server slash commands are registered",
      );
    } catch (error) {
      logger.error({ err: error }, "Discord slash commands could not be registered");
    }
  });

  client.on(Events.MessageCreate, (message) => {
    recordLiveMessage(message);
    void handleMessage(message).catch((error: unknown) => {
      logger.error({ err: error }, "Discord message handler failed");
    });
  });

  client.on(Events.InteractionCreate, (interaction) => {
    void handleInteraction(interaction).catch((error: unknown) => {
      logger.error({ err: error }, "Discord interaction handler failed");
    });
  });

  client.on(Events.Error, (error) => {
    logger.error({ err: error }, "Discord client error");
  });

  try {
    await client.login(token);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (errorMessage.includes("disallowed intents")) {
      logger.error(
        "Discord rejected the requested intents. In the Discord Developer Portal, open Bot and enable Message Content Intent and Server Members Intent.",
      );
    } else {
      logger.error({ err: error }, "Discord bot login failed");
    }
  }
}