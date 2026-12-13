import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // كل سجلات النظام: المجموعة + المفتاح + البيانات
  docs: defineTable({
    col: v.string(),
    key: v.string(),
    data: v.string(), // JSON نصي لتفادي قيود أسماء الحقول
  })
    .index("by_col", ["col"])
    .index("by_col_and_key", ["col", "key"]),
  // رمز المتجر (مُشفّر) — يحمي البيانات من أي شخص لا يملك الرمز
  store: defineTable({
    codeHash: v.string(),
    createdAt: v.number(),
  }),
});
