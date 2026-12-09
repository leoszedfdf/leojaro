// Export your models here. Add one export per file
// export * from "./posts";
//
// Each model/table should ideally be split into different files.
// Each model/table should define a Drizzle table, insert schema, and types:
//
//   import { pgTable, text, serial } from "drizzle-orm/pg-core";
//   import { createInsertSchema } from "drizzle-zod";
//   import { z } from "zod/v4";
//
//   export const postsTable = pgTable("posts", {
//     id: serial("id").primaryKey(),
//     title: text("title").notNull(),
//   });
//
//   export const insertPostSchema = createInsertSchema(postsTable).omit({ id: true });
//   export type InsertPost = z.infer<typeof insertPostSchema>;
//   export type Post = typeof postsTable.$inferSelect;

export * from "./discord-appeals";
export * from "./discord-giveaway-entries";
export * from "./discord-giveaways";
export * from "./discord-message-stats";
export * from "./discord-moderation-migrations";
export * from "./discord-staff-quota-periods";
export * from "./discord-staff-quota-reviews";
export * from "./discord-staff-quota-schedules";
export * from "./discord-warnings";