import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WINTER_COLORS,
  WINTER_FOOTER,
  winterEmbed,
  winterProgress,
  winterTitle,
} from "./discord-theme.ts";

test("winter embeds share the holiday color, footer, and timestamp", () => {
  const embed = winterEmbed().toJSON();

  assert.equal(embed.color, WINTER_COLORS.pine);
  assert.equal(embed.footer.text, WINTER_FOOTER);
  assert.ok(embed.timestamp);
});

test("winter titles stay within Discord's title limit", () => {
  const title = winterTitle("🎄", "A".repeat(300));

  assert.equal(title.length, 256);
  assert.ok(title.startsWith("🎄 "));
});

test("quota progress is bounded from zero to one hundred percent", () => {
  assert.match(winterProgress(0, 220), /`0%`$/);
  assert.match(winterProgress(110, 220), /`50%`$/);
  assert.match(winterProgress(240, 220), /`100%`$/);
});
