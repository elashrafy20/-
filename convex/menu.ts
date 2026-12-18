import { query, mutation, QueryCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";

/*
 * المنيو العام للعملاء: يعمل بدون رمز المتجر ولا يكشف إلا ما يلزم العميل.
 * لا يقرأ المبيعات ولا العملاء ولا المستخدمين ولا أي بيانات داخلية.
 */

type Row = { _id: any; col: string; key: string; data: string };

const r2 = (n: number) => Math.round(((+n || 0) + Number.EPSILON) * 100) / 100;
const parse = (s: string | undefined | null): any => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

async function rowsOf(ctx: QueryCtx, col: string): Promise<Row[]> {
  return (await ctx.db.query("docs").withIndex("by_col", (q) => q.eq("col", col)).collect()) as Row[];
}
async function rowOf(ctx: QueryCtx, col: string, key: string): Promise<Row | null> {
  return (await ctx.db.query("docs").withIndex("by_col_and_key", (q) => q.eq("col", col).eq("key", key)).unique()) as Row | null;
}

/** اشتراك المتجر منتهٍ؟ (لنسخ العملاء فقط؛ بدون سجل = يعمل) */
async function licOff(ctx: QueryCtx): Promise<boolean> {
  const l = parse((await rowOf(ctx, "meta", "lic"))?.data);
  return !!(l && typeof l.exp === "number" && l.exp < Date.now());
}

/** إعدادات المنيو بنفس القيم الافتراضية المستخدمة في الواجهة */
function menuCfg(m: any) {
  return Object.assign({ title: "", sub: "قائمة الطعام", wa: "", accent: "#172554", oos: "dim", order: true, note: "", delOn: true, delFee: 0, freeOver: 0 }, m || {});
}
function shopCfg(s: any) {
  return Object.assign({ name: "", vatNo: "", addr: "", phone: "", cur: "SAR", rate: 15, incl: true, footer: "" }, s || {});
}

/** الحقول التي يحتاجها المنيو فقط (بدون سعر التكلفة أو بيانات الموردين) */
function pubProduct(p: any) {
  return { name: p.name || "", price: +p.price || 0, cat: p.cat || "", stock: +p.stock || 0, min: +p.min || 0, track: p.track === false ? false : true, menu: p.menu || {} };
}
function pubCat(c: any) {
  return { name: c.name || "", img: c.img || "", order: c.order ?? 9999, hide: !!c.hide };
}

/** وقت المتجر (السعودية أو مصر) لاختبار أيام وساعات أكواد الخصم */
function shopNow(cur: string) {
  const tz = cur === "EGP" ? "Africa/Cairo" : "Asia/Riyadh";
  const d = new Date();
  try {
    const p: Record<string, string> = {};
    new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(d).forEach((x) => { p[x.type] = x.value; });
    const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
    return { day: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, wd };
  } catch {
    const t = new Date(d.getTime() + 3 * 3600 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return { day: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`, hm: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`, wd: t.getUTCDay() };
  }
}

const DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const normCode = (x: string) =>
  String(x || "").replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)))
    .replace(/[\s‎‏‪-‮]/g, "").toUpperCase();

/** نفس قواعد الواجهة لتقييم كود الخصم، لطلبات المنيو وبدون حساب عميل */
function couponEval(c: any, sub: number, cur: string): { ok: true; disc: number } | { ok: false; err: string } {
  if (!c.active) return { ok: false, err: "الكود موقوف حاليًا" };
  const n = shopNow(cur);
  if (c.start && n.day < c.start) return { ok: false, err: `الكود يبدأ من ${c.start}` };
  if (c.end && n.day > c.end) return { ok: false, err: "انتهت صلاحية الكود" };
  if (c.days && c.days.length && c.days.length < 7 && !c.days.includes(n.wd)) return { ok: false, err: `الكود متاح أيام: ${c.days.map((d: number) => DAYS[d]).join("، ")}` };
  if (c.tFrom && c.tTo) {
    const inT = c.tFrom <= c.tTo ? n.hm >= c.tFrom && n.hm <= c.tTo : n.hm >= c.tFrom || n.hm <= c.tTo;
    if (!inT) return { ok: false, err: `الكود متاح من ${c.tFrom} إلى ${c.tTo}` };
  }
  if (c.limit && (c.used || 0) >= c.limit) return { ok: false, err: "انتهى عدد مرات استخدام الكود" };
  if (c.perCust) return { ok: false, err: "هذا الكود يحتاج حساب عميل، اطلبه من المحل" };
  if (c.where && c.where !== "all" && c.where !== "menu") return { ok: false, err: "الكود خاص بالشراء من المحل" };
  if (c.min && sub < c.min) return { ok: false, err: `الحد الأدنى للطلب ${(+c.min).toFixed(2)}` };
  let d = c.type === "pct" ? (sub * (+c.value || 0)) / 100 : +c.value || 0;
  if (c.type === "pct" && c.maxDisc) d = Math.min(d, +c.maxDisc);
  return { ok: true, disc: r2(Math.min(d, sub)) };
}

async function findCoupon(ctx: QueryCtx, code: string) {
  const k = normCode(code);
  if (!k || k.length > 40) return null;
  for (const r of await rowsOf(ctx, "coupons")) {
    const c = parse(r.data);
    if (c && c.code === k) return { row: r, c };
  }
  return null;
}

/** محتوى المنيو: اسم المحل وإعدادات المنيو والأصناف الظاهرة والأقسام */
export const info = query({
  args: {},
  returns: v.union(v.null(), v.object({
    settings: v.string(),
    menu: v.string(),
    products: v.array(v.object({ k: v.string(), d: v.string() })),
    cats: v.array(v.object({ k: v.string(), d: v.string() })),
  })),
  handler: async (ctx) => {
    if (!(await ctx.db.query("store").first())) return null;
    const s = shopCfg(parse((await rowOf(ctx, "meta", "settings"))?.data));
    const m = menuCfg(parse((await rowOf(ctx, "meta", "menu"))?.data));
    const cats = (await rowsOf(ctx, "cats")).map((r) => ({ r, c: parse(r.data) })).filter((x) => x.c);
    const hidden = new Set(cats.filter((x) => x.c.hide).map((x) => String(x.c.name || "").trim()));
    const products: { k: string; d: string }[] = [];
    for (const r of await rowsOf(ctx, "products")) {
      const p = parse(r.data);
      if (!p || p.archived || (p.menu && p.menu.hide) || hidden.has(String(p.cat || "").trim())) continue;
      products.push({ k: r.key, d: JSON.stringify(pubProduct(p)) });
    }
    const br = parse((await rowOf(ctx, "meta", "brand"))?.data) || {};
    return {
      settings: JSON.stringify({ name: s.name, addr: s.addr, phone: s.phone, cur: s.cur, rate: s.rate, incl: s.incl, vatNo: s.vatNo, footer: s.footer,
        logo: typeof br.logo === "string" && br.logo.length < 300000 ? br.logo : "", off: await licOff(ctx) }),
      menu: JSON.stringify(m),
      products,
      cats: cats.map((x) => ({ k: x.r.key, d: JSON.stringify(pubCat(x.c)) })),
    };
  },
});

/** البحث عن كود خصم كتبه العميل (يعيد شروط الكود فقط) */
export const coupon = query({
  args: { code: v.string() },
  returns: v.union(v.null(), v.object({ k: v.string(), d: v.string() })),
  handler: async (ctx, { code }) => {
    const f = await findCoupon(ctx, code);
    if (!f) return null;
    const c = f.c;
    const safe = { code: c.code, active: !!c.active, start: c.start || "", end: c.end || "", days: c.days || [], tFrom: c.tFrom || "", tTo: c.tTo || "",
      limit: +c.limit || 0, used: +c.used || 0, perCust: +c.perCust || 0, where: c.where || "all", min: +c.min || 0, type: c.type || "amt", value: +c.value || 0, maxDisc: +c.maxDisc || 0 };
    return { k: f.row.key, d: JSON.stringify(safe) };
  },
});

const rand = () => {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
};
const clip = (s: string, n: number) => String(s || "").trim().slice(0, n);

/** إرسال طلب من المنيو: الأسعار والخصم والرقم تُحسب هنا وليس في جهاز العميل */
export const place = mutation({
  args: {
    items: v.array(v.object({ pid: v.string(), qty: v.number() })),
    type: v.union(v.literal("local"), v.literal("take"), v.literal("del")),
    name: v.string(),
    extra: v.string(),
    note: v.string(),
    coupon: v.optional(v.string()),
  },
  returns: v.object({ id: v.string(), no: v.string(), tok: v.string(), order: v.string() }),
  handler: async (ctx, a) => {
    if (!(await ctx.db.query("store").first())) throw new ConvexError("المتجر غير مفعّل");
    const s = shopCfg(parse((await rowOf(ctx, "meta", "settings"))?.data));
    const m = menuCfg(parse((await rowOf(ctx, "meta", "menu"))?.data));
    if (await licOff(ctx)) throw new ConvexError("المتجر متوقف مؤقتًا");
    if (!m.order) throw new ConvexError("الطلب من المنيو متوقف حاليًا");
    if (a.type === "del" && m.delOn === false) throw new ConvexError("التوصيل متوقف حاليًا");
    const extra = clip(a.extra, 200), name = clip(a.name, 60), note = clip(a.note, 300);
    if (a.type === "local" && !extra) throw new ConvexError("اكتب رقم الطاولة");
    if (a.type === "del" && !extra) throw new ConvexError("اكتب عنوان التوصيل");
    if (!a.items.length || a.items.length > 50) throw new ConvexError("السلة فارغة");

    const want = new Map<string, number>();
    for (const it of a.items) {
      const q = Math.floor(+it.qty);
      if (!(q >= 1 && q <= 99)) throw new ConvexError("كمية غير صحيحة");
      want.set(it.pid, (want.get(it.pid) || 0) + q);
    }
    const hiddenCats = new Set((await rowsOf(ctx, "cats")).map((r) => parse(r.data)).filter((c) => c && c.hide).map((c) => String(c.name || "").trim()));
    const items: { pid: string; name: string; price: number; qty: number }[] = [];
    for (const [pid, qty] of want) {
      const p = parse((await rowOf(ctx, "products", pid))?.data);
      if (!p || p.archived || (p.menu && p.menu.hide) || hiddenCats.has(String(p.cat || "").trim())) throw new ConvexError("أحد الأصناف لم يعد متاحًا، حدّث الصفحة");
      if (p.track !== false && qty > (+p.stock || 0)) throw new ConvexError(`الكمية المتاحة من ${p.name} هي ${+p.stock || 0}`);
      items.push({ pid, name: String(p.name || ""), price: +p.price || 0, qty });
    }

    const sub = r2(items.reduce((x, l) => x + l.price * l.qty, 0));
    const fee = a.type === "del" && +m.delFee > 0 && !(+m.freeOver > 0 && sub >= +m.freeOver) ? r2(m.delFee) : 0;
    let disc = 0, cpRef: { id: string; code: string } | null = null, cpRow: Row | null = null, cpDoc: any = null;
    if (a.coupon && normCode(a.coupon)) {
      const f = await findCoupon(ctx, a.coupon);
      if (!f) throw new ConvexError("كود الخصم غير موجود");
      const r = couponEval(f.c, sub, s.cur);
      if (!r.ok) throw new ConvexError("كود الخصم: " + r.err);
      disc = r.disc; cpRef = { id: f.row.key, code: f.c.code }; cpRow = f.row; cpDoc = f.c;
    }
    const rate = +s.rate || 0, after = r2(sub - disc + fee);
    const vat = s.incl ? r2((after * rate) / (100 + rate)) : r2((after * rate) / 100);
    const total = s.incl ? after : r2(after + vat);

    const cRow = await rowOf(ctx, "meta", "ocounter");
    const n = (+(parse(cRow?.data) || {}).n || 0) + 1;
    if (cRow) await ctx.db.replace(cRow._id, { col: "meta", key: "ocounter", data: JSON.stringify({ n }) });
    else await ctx.db.insert("docs", { col: "meta", key: "ocounter", data: JSON.stringify({ n }) });

    const id = Date.now().toString(36) + rand().slice(0, 8);
    const tok = rand();
    const order = { no: String(n), at: new Date().toISOString(), status: "new", type: a.type, name, extra, note, items, sub, fee, phone: "", disc, coupon: cpRef, loy: null, vat, total, src: "menu", custId: "", pubTok: tok };
    await ctx.db.insert("docs", { col: "orders", key: id, data: JSON.stringify(order) });

    if (cpRow && cpDoc) {
      const c2 = { ...cpDoc, used: (cpDoc.used || 0) + 1, lastUsed: new Date().toISOString(), saved: r2((cpDoc.saved || 0) + disc) };
      await ctx.db.replace(cpRow._id, { col: "coupons", key: cpRow.key, data: JSON.stringify(c2) });
    }
    return { id, no: String(n), tok, order: JSON.stringify(pubOrder(order)) };
  },
});

/** ما يراه العميل من طلبه */
function pubOrder(d: any) {
  return { no: String(d.no || ""), at: d.at || "", status: d.status || "new", type: d.type || "local", name: d.name || "", extra: d.extra || "", note: d.note || "",
    items: (d.items || []).map((l: any) => ({ pid: l.pid, name: l.name, price: +l.price || 0, qty: +l.qty || 0 })),
    sub: +d.sub || 0, fee: +d.fee || 0, disc: +d.disc || 0, vat: +d.vat || 0, total: +d.total || 0, src: "menu",
    coupon: d.coupon ? { code: d.coupon.code || "" } : null };
}

/** متابعة حالة طلبات العميل على هذا الجهاز فقط (بالرقم السري لكل طلب) */
export const track = query({
  args: { list: v.array(v.object({ id: v.string(), tok: v.string() })) },
  returns: v.array(v.object({ k: v.string(), d: v.string() })),
  handler: async (ctx, { list }) => {
    const out: { k: string; d: string }[] = [];
    for (const it of list.slice(0, 20)) {
      if (!/^[a-f0-9]{24}$/.test(it.tok)) continue;
      const d = parse((await rowOf(ctx, "orders", it.id))?.data);
      if (d && d.pubTok === it.tok) out.push({ k: it.id, d: JSON.stringify(pubOrder(d)) });
    }
    return out;
  },
});
