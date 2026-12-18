import { query, mutation, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";

/*
 * تفعيل المتاجر (الاشتراكات): يعمل على نسخة صاحب النظام فقط.
 * كل متجر عميل يُعرَّف ببصمة رمز متجره (لا يُخزَّن الرمز نفسه).
 * لوحة التفعيل تتطلب رمز متجر صاحب النظام.
 */

async function hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const licH = (code: string) => hex("kashier-lic:" + code.trim());
const isH = (h: string) => /^[0-9a-f]{64}$/.test(h);
const FOREVER = 9e15;

async function owner(ctx: QueryCtx, code: string) {
  const s = await ctx.db.query("store").first();
  if (!s) throw new ConvexError("NO_STORE");
  if ((await hex("kashier:" + code)) !== s.codeHash) throw new ConvexError("BAD_CODE");
}
const byH = (ctx: QueryCtx, h: string) => ctx.db.query("lic").withIndex("by_h", (q) => q.eq("h", h)).unique();
const bySn = (ctx: QueryCtx, sn: string) => ctx.db.query("lic").withIndex("by_sn", (q) => q.eq("sn", sn)).first();

/** حالة متجر عميل (تحديث لحظي) */
export const status = query({
  args: { h: v.string() },
  returns: v.object({ found: v.boolean(), exp: v.number() }),
  handler: async (ctx, { h }) => {
    if (!isH(h)) return { found: false, exp: 0 };
    const r = await byH(ctx, h);
    return r ? { found: true, exp: r.exp } : { found: false, exp: 0 };
  },
});

/** المتجر يعرّف نفسه (الاسم وآخر ظهور) ليظهر في لوحة التفعيل */
export const hello = mutation({
  args: { h: v.string(), name: v.string() },
  returns: v.null(),
  handler: async (ctx, { h, name }) => {
    if (!isH(h)) return null;
    const nm = String(name || "").trim().slice(0, 60), t = Date.now();
    const r = await byH(ctx, h);
    if (r) { if (t - r.seen > 10 * 60000 || (nm && nm !== r.name)) await ctx.db.patch(r._id, { seen: t, name: nm || r.name }); return null; }
    if ((await ctx.db.query("lic").take(3001)).length > 3000) return null;
    await ctx.db.insert("lic", { h, sn: h.slice(0, 8).toUpperCase(), name: nm, exp: 0, plan: "", seen: t, created: t });
    return null;
  },
});

/** عند تغيير رمز المتجر ينتقل اشتراكه للرمز الجديد */
export const rekey = mutation({
  args: { old: v.string(), next: v.string() },
  returns: v.null(),
  handler: async (ctx, { old, next }) => {
    if (!isH(old) || !isH(next) || old === next) return null;
    const r = await byH(ctx, old);
    if (!r || (await byH(ctx, next))) return null;
    await ctx.db.patch(r._id, { h: next, sn: next.slice(0, 8).toUpperCase() });
    return null;
  },
});

const rowV = v.object({ sn: v.string(), name: v.string(), exp: v.number(), plan: v.string(), seen: v.number(), created: v.number() });

/** لوحة التفعيل: كل المتاجر */
export const vList = query({
  args: { code: v.string() },
  returns: v.array(rowV),
  handler: async (ctx, { code }) => {
    await owner(ctx, code);
    const rows = await ctx.db.query("lic").take(3000);
    return rows.sort((a, b) => b.seen - a.seen).map((r) => ({ sn: r.sn, name: r.name, exp: r.exp, plan: r.plan, seen: r.seen, created: r.created }));
  },
});

/** تفعيل / تمديد / إيقاف متجر برمزه أو برقمه */
export const vSet = mutation({
  args: {
    code: v.string(),
    key: v.string(),
    act: v.union(v.literal("add"), v.literal("forever"), v.literal("stop")),
    n: v.number(),
    unit: v.union(v.literal("d"), v.literal("m"), v.literal("y")),
    name: v.optional(v.string()),
  },
  returns: v.object({ sn: v.string(), exp: v.number(), name: v.string() }),
  handler: async (ctx, a) => {
    await owner(ctx, a.code);
    const key = a.key.trim();
    if (!key) throw new ConvexError("أدخل رمز المتجر أو رقمه");
    const asSn = /^[0-9A-Fa-f]{8}$/.test(key) ? key.toUpperCase() : "";
    let r = asSn ? await bySn(ctx, asSn) : null;
    if (!r) r = await byH(ctx, await licH(key));
    if (!r && key.length < 6) throw new ConvexError("لا يوجد متجر بهذا الرقم");
    const t = Date.now(), nm = String(a.name || "").trim().slice(0, 60);
    let exp: number, plan: string;
    if (a.act === "stop") { exp = t - 1; plan = "موقوف"; }
    else if (a.act === "forever") { exp = FOREVER; plan = "دائم"; }
    else {
      const n = Math.floor(+a.n);
      if (!(n >= 1 && n <= (a.unit === "d" ? 3650 : a.unit === "m" ? 120 : 10))) throw new ConvexError("مدة غير صحيحة");
      const base = new Date(Math.max(t, r && r.exp < FOREVER ? r.exp : t));
      if (a.unit === "d") base.setTime(base.getTime() + n * 864e5);
      else if (a.unit === "m") base.setMonth(base.getMonth() + n);
      else base.setFullYear(base.getFullYear() + n);
      exp = base.getTime();
      plan = n + " " + (a.unit === "d" ? "يوم" : a.unit === "m" ? "شهر" : "سنة");
    }
    if (r) {
      await ctx.db.patch(r._id, { exp, plan, ...(nm ? { name: nm } : {}) });
      return { sn: r.sn, exp, name: nm || r.name };
    }
    const h = await licH(key);
    const sn = h.slice(0, 8).toUpperCase();
    await ctx.db.insert("lic", { h, sn, name: nm, exp, plan, seen: 0, created: t });
    return { sn, exp, name: nm };
  },
});

/** حذف متجر من القائمة */
export const vDel = mutation({
  args: { code: v.string(), sn: v.string() },
  returns: v.null(),
  handler: async (ctx, { code, sn }) => {
    await owner(ctx, code);
    const r = await bySn(ctx, sn.toUpperCase());
    if (r) await ctx.db.delete(r._id);
    return null;
  },
});
