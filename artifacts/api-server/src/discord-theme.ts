import { EmbedBuilder } from "discord.js";

export const WINTER_COLORS = {
  pine: 0x17483b,
  deepPine: 0x10372d,
  holly: 0x2d7451,
  cranberry: 0xa43143,
  gold: 0xc49a3a,
  frost: 0x7daebe,
} as const;

export const WINTER_FOOTER = "❄️ LEO MODERATION • WINTER EDITION";

export function winterEmbed(color: number = WINTER_COLORS.pine): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(color)
    .setFooter({ text: WINTER_FOOTER })
    .setTimestamp();
}

export function winterTitle(icon: string, title: string): string {
  return `${icon} ${title}`.slice(0, 256);
}

export function winterProgress(current: number, total: number): string {
  const safeCurrent = Number.isFinite(current) ? Math.max(0, current) : 0;
  const safeTotal = Number.isFinite(total) ? Math.max(1, total) : 1;
  const percent = Math.min(100, Math.round((safeCurrent / safeTotal) * 100));
  const filled = Math.round(percent / 10);
  const bar = `${"🟩".repeat(filled)}${"⬜".repeat(10 - filled)}`;
  return `${bar} \`${percent}%\``;
}
