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
  // اشتراكات متاجر العملاء (تُستخدم في نسخة صاحب النظام فقط)
  lic: defineTable({
    h: v.string(), // بصمة رمز متجر العميل
    sn: v.string(), // رقم المتجر المختصر
    name: v.string(),
    exp: v.number(), // نهاية الاشتراك (0 = غير مفعّل)
    plan: v.string(),
    seen: v.number(),
    created: v.number(),
  })
    .index("by_h", ["h"])
    .index("by_sn", ["sn"]),
});
