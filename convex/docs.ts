import { query, mutation, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";

const COLS = [
  "products", "customers", "sales", "returns", "expenses", "shifts", "moves", "held",
  "meta", "cats", "orders", "users", "coupons", "purchases", "cpays", "kitchen",
] as const;

const colV = v.union(...COLS.map((c) => v.literal(c)));

async function sha(code: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("kashier:" + code));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function check(ctx: QueryCtx, code: string) {
  const s = await ctx.db.query("store").first();
  if (!s) throw new ConvexError("NO_STORE");
  if ((await sha(code)) !== s.codeHash) throw new ConvexError("BAD_CODE");
}

/** هل تم إنشاء رمز المتجر؟ */
export const status = query({
  args: {},
  returns: v.object({ claimed: v.boolean() }),
  handler: async (ctx) => ({ claimed: (await ctx.db.query("store").first()) !== null }),
});

/** التحقق من رمز المتجر */
export const verify = query({
  args: { code: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { code }) => {
    const s = await ctx.db.query("store").first();
    return !!s && (await sha(code)) === s.codeHash;
  },
});

/** إنشاء رمز المتجر لأول مرة فقط */
export const claim = mutation({
  args: { code: v.string() },
  returns: v.null(),
  handler: async (ctx, { code }) => {
    if (code.length < 6) throw new ConvexError("SHORT_CODE");
    if (await ctx.db.query("store").first()) throw new ConvexError("ALREADY_CLAIMED");
    await ctx.db.insert("store", { codeHash: await sha(code), createdAt: Date.now() });
    return null;
  },
});

/** كل سجلات مجموعة واحدة (تحديث لحظي) */
export const list = query({
  args: { code: v.string(), col: colV },
  returns: v.array(v.object({ k: v.string(), d: v.string() })),
  handler: async (ctx, { code, col }) => {
    await check(ctx, code);
    const rows = await ctx.db.query("docs").withIndex("by_col", (q) => q.eq("col", col)).collect();
    return rows.map((r) => ({ k: r.key, d: r.data }));
  },
});

/** حفظ أو تحديث سجل */
export const put = mutation({
  args: { code: v.string(), col: colV, key: v.string(), data: v.string() },
  returns: v.null(),
  handler: async (ctx, { code, col, key, data }) => {
    await check(ctx, code);
    const ex = await ctx.db.query("docs").withIndex("by_col_and_key", (q) => q.eq("col", col).eq("key", key)).unique();
    if (ex) await ctx.db.replace(ex._id, { col, key, data });
    else await ctx.db.insert("docs", { col, key, data });
    return null;
  },
});

/** حذف سجل */
export const remove = mutation({
  args: { code: v.string(), col: colV, key: v.string() },
  returns: v.null(),
  handler: async (ctx, { code, col, key }) => {
    await check(ctx, code);
    const ex = await ctx.db.query("docs").withIndex("by_col_and_key", (q) => q.eq("col", col).eq("key", key)).unique();
    if (ex) await ctx.db.delete(ex._id);
    return null;
  },
});

/** استيراد نسخة احتياطية على دفعات */
export const importMany = mutation({
  args: {
    code: v.string(),
    items: v.array(v.object({ col: colV, key: v.string(), data: v.string() })),
  },
  returns: v.number(),
  handler: async (ctx, { code, items }) => {
    await check(ctx, code);
    if (items.length > 200) throw new ConvexError("BATCH_TOO_LARGE");
    for (const it of items) {
      const ex = await ctx.db.query("docs").withIndex("by_col_and_key", (q) => q.eq("col", it.col).eq("key", it.key)).unique();
      if (ex) await ctx.db.replace(ex._id, it);
      else await ctx.db.insert("docs", it);
    }
    return items.length;
  },
});
