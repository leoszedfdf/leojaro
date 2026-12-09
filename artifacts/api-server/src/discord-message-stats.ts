export type DailyMessageCounts = Record<string, number>;

export type MessageStatsRecord = {
  guildId: string;
  userId: string;
  total: number;
  daily: DailyMessageCounts;
  complete: boolean;
  updatedAt: number;
};

export type ImportedMessageStatsRecord = Omit<
  MessageStatsRecord,
  "complete"
> & {
  historyIndexed: boolean;
};

export type MessageStatsImportTransaction = {
  isImported(): Promise<boolean>;
  insertBatch(records: ImportedMessageStatsRecord[]): Promise<void>;
  markImported(): Promise<void>;
};

export const LEGACY_MESSAGE_STATS_IMPORT_KEY = "discord-message-stats-json-v1";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isDailyMessageCounts(value: unknown): value is DailyMessageCounts {
  return (
    isPlainObject(value) &&
    Object.entries(value).every(([day, amount]) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
      const timestamp = Date.parse(`${day}T00:00:00.000Z`);
      return (
        Number.isFinite(timestamp) &&
        new Date(timestamp).toISOString().slice(0, 10) === day &&
        typeof amount === "number" &&
        Number.isSafeInteger(amount) &&
        amount >= 0
      );
    })
  );
}

export function isLegacyMessageStatsRecord(
  value: unknown,
): value is MessageStatsRecord {
  return (
    isPlainObject(value) &&
    typeof value.guildId === "string" &&
    typeof value.userId === "string" &&
    typeof value.total === "number" &&
    Number.isSafeInteger(value.total) &&
    value.total >= 0 &&
    isDailyMessageCounts(value.daily) &&
    typeof value.complete === "boolean" &&
    typeof value.updatedAt === "number" &&
    Number.isFinite(value.updatedAt)
  );
}

export async function importLegacyMessageStatsRecords(
  records: readonly unknown[],
  transaction: MessageStatsImportTransaction,
): Promise<number | null> {
  if (await transaction.isImported()) return null;

  const validRecords = records.filter(isLegacyMessageStatsRecord);
  for (let offset = 0; offset < validRecords.length; offset += 250) {
    await transaction.insertBatch(
      validRecords.slice(offset, offset + 250).map((record) => ({
        guildId: record.guildId,
        userId: record.userId,
        total: record.total,
        daily: record.daily,
        historyIndexed: record.complete,
        updatedAt: record.updatedAt,
      })),
    );
  }
  await transaction.markImported();
  return validRecords.length;
}

export type MessageStatsIncrement = {
  guildId: string;
  userId: string;
  day: string;
  updatedAt: number;
};

export function createSerializedMessageStatsWriter(
  increment: (entry: MessageStatsIncrement) => Promise<void>,
  onError: (error: unknown, guildId: string, userId: string) => void,
  now: () => number = Date.now,
): {
  persist(guildId: string, userId: string, day: string): Promise<void>;
  waitFor(guildId: string, userId: string): Promise<void>;
} {
  const queues = new Map<string, Promise<void>>();

  const persist = (
    guildId: string,
    userId: string,
    day: string,
  ): Promise<void> => {
    const key = `${guildId}:${userId}`;
    const previous = queues.get(key) ?? Promise.resolve();
    const write = previous
      .catch(() => undefined)
      .then(() => increment({ guildId, userId, day, updatedAt: now() }))
      .catch((error: unknown) => {
        onError(error, guildId, userId);
      });
    queues.set(key, write);
    void write.then(() => {
      if (queues.get(key) === write) queues.delete(key);
    });
    return write;
  };

  return {
    persist,
    async waitFor(guildId, userId) {
      await queues.get(`${guildId}:${userId}`);
    },
  };
}

function startOfToday(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function startOfWeek(now: number): number {
  const today = new Date(startOfToday(now));
  const day = today.getUTCDay();
  const daysSinceMonday = day === 0 ? 6 : day - 1;
  return startOfToday(now) - daysSinceMonday * 24 * 60 * 60 * 1000;
}

function startOfMonth(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

function countDailyMessages(
  daily: DailyMessageCounts,
  startTimestamp: number,
): number {
  let result = 0;
  for (const [day, dayCount] of Object.entries(daily)) {
    if (Date.parse(`${day}T00:00:00.000Z`) >= startTimestamp)
      result += dayCount;
  }
  return result;
}

export type MessageCountResult = {
  total: number;
  today: number;
  thisWeek: number;
  thisMonth: number;
};

export function countMessageStats(
  daily: DailyMessageCounts,
  total: number,
  now: number = Date.now(),
): MessageCountResult {
  return {
    total,
    today: countDailyMessages(daily, startOfToday(now)),
    thisWeek: countDailyMessages(daily, startOfWeek(now)),
    thisMonth: countDailyMessages(daily, startOfMonth(now)),
  };
}
