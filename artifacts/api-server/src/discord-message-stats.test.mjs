import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countMessageStats,
  createSerializedMessageStatsWriter,
  importLegacyMessageStatsRecords,
  LEGACY_MESSAGE_STATS_IMPORT_KEY,
} from "./discord-message-stats.ts";

test("concurrent increments for one member preserve every message and day", async () => {
  const rows = new Map();
  let writes = 0;
  const writer = createSerializedMessageStatsWriter(
    async ({ guildId, userId, day }) => {
      await new Promise((resolve) => setImmediate(resolve));
      const key = `${guildId}:${userId}`;
      const row = rows.get(key) ?? { total: 0, daily: {} };
      row.total += 1;
      row.daily[day] = (row.daily[day] ?? 0) + 1;
      rows.set(key, row);
      writes += 1;
    },
    (error) => {
      throw error;
    },
  );

  const increments = Array.from({ length: 240 }, (_, index) =>
    writer.persist(
      "guild-1",
      "user-1",
      index % 3 === 0 ? "2026-03-01" : "2026-03-02",
    ),
  );
  await Promise.all(increments);

  assert.equal(writes, 240);
  assert.deepEqual(rows.get("guild-1:user-1"), {
    total: 240,
    daily: {
      "2026-03-01": 80,
      "2026-03-02": 160,
    },
  });
});

test("a failed increment does not block later messages for that member", async () => {
  let attempts = 0;
  const errors = [];
  let total = 0;
  const writer = createSerializedMessageStatsWriter(
    async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("temporary database error");
      total += 1;
    },
    (error) => errors.push(error),
  );

  await Promise.all([
    writer.persist("guild-1", "user-1", "2026-03-02"),
    writer.persist("guild-1", "user-1", "2026-03-02"),
  ]);

  assert.equal(attempts, 2);
  assert.equal(total, 1);
  assert.equal(errors.length, 1);
});

test("message count reads wait until that member's queued write finishes", async () => {
  let releaseIncrement;
  let signalStarted;
  const started = new Promise((resolve) => {
    signalStarted = resolve;
  });
  const writer = createSerializedMessageStatsWriter(
    async () => {
      signalStarted();
      await new Promise((resolve) => {
        releaseIncrement = resolve;
      });
    },
    (error) => {
      throw error;
    },
  );
  const pendingWrite = writer.persist("guild-1", "user-1", "2026-03-02");
  await started;
  let readFinished = false;
  const pendingRead = writer.waitFor("guild-1", "user-1").then(() => {
    readFinished = true;
  });

  await Promise.resolve();
  assert.equal(readFinished, false);
  releaseIncrement();
  await Promise.all([pendingWrite, pendingRead]);
  assert.equal(readFinished, true);
});

test("daily totals respect UTC today, Monday-based week, month, and lifetime boundaries", () => {
  const daily = {
    "2026-01-31": 10,
    "2026-02-01": 11,
    "2026-02-28": 12,
    "2026-03-01": 13,
    "2026-03-02": 14,
    "2026-03-03": 15,
    "2026-03-04": 16,
  };
  const now = Date.parse("2026-03-04T12:34:56.000Z");

  assert.deepEqual(countMessageStats(daily, 91, now), {
    today: 16,
    thisWeek: 45,
    thisMonth: 58,
    total: 91,
  });
});

test("legacy import validates rows, maps history status, batches, and is one-time", async () => {
  const imported = new Map();
  let migrationMarked = false;
  const insertedBatchSizes = [];
  const transaction = {
    async isImported() {
      return migrationMarked;
    },
    async insertBatch(records) {
      insertedBatchSizes.push(records.length);
      for (const record of records) {
        const key = `${record.guildId}:${record.userId}`;
        if (!imported.has(key)) imported.set(key, record);
      }
    },
    async markImported() {
      migrationMarked = true;
    },
  };
  const records = Array.from({ length: 252 }, (_, index) => ({
    guildId: "guild-1",
    userId: `user-${index}`,
    total: index,
    daily: { "2026-03-02": index },
    complete: index % 2 === 0,
    updatedAt: 1_700_000_000_000 + index,
  }));
  records.push(
    {
      guildId: "guild-1",
      userId: "negative",
      total: -1,
      daily: {},
      complete: false,
      updatedAt: 1,
    },
    {
      guildId: "guild-1",
      userId: "invalid-date",
      total: 1,
      daily: { "2026-02-30": 1 },
      complete: false,
      updatedAt: 1,
    },
  );

  const firstImport = await importLegacyMessageStatsRecords(
    records,
    transaction,
  );
  const secondImport = await importLegacyMessageStatsRecords(
    records,
    transaction,
  );

  assert.equal(firstImport, 252);
  assert.equal(secondImport, null);
  assert.equal(
    LEGACY_MESSAGE_STATS_IMPORT_KEY,
    "discord-message-stats-json-v1",
  );
  assert.deepEqual(insertedBatchSizes, [250, 2]);
  assert.equal(imported.size, 252);
  assert.equal(imported.get("guild-1:user-0").historyIndexed, true);
  assert.equal(imported.get("guild-1:user-1").historyIndexed, false);
  assert.equal(migrationMarked, true);
});

test("legacy import does not mark migration complete when insertion fails", async () => {
  let migrationMarked = false;
  const transaction = {
    async isImported() {
      return false;
    },
    async insertBatch() {
      throw new Error("database unavailable");
    },
    async markImported() {
      migrationMarked = true;
    },
  };

  await assert.rejects(
    importLegacyMessageStatsRecords(
      [
        {
          guildId: "guild-1",
          userId: "user-1",
          total: 1,
          daily: {},
          complete: false,
          updatedAt: 1,
        },
      ],
      transaction,
    ),
    /database unavailable/,
  );
  assert.equal(migrationMarked, false);
});
