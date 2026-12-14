import { mutation } from "./_generated/server";
import { v, ConvexError } from "convex/values";

async function sha(code: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("kashier:" + code));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** تغيير رمز المتجر: يتطلب الرمز الحالي، وبعده تتوقف كل الروابط والأجهزة التي تحمل الرمز القديم */
export const rotate = mutation({
  args: { code: v.string(), next: v.string() },
  returns: v.null(),
  handler: async (ctx, { code, next }) => {
    const s = await ctx.db.query("store").first();
    if (!s) throw new ConvexError("NO_STORE");
    if ((await sha(code)) !== s.codeHash) throw new ConvexError("BAD_CODE");
    const n = next.trim();
    if (n.length < 6) throw new ConvexError("SHORT_CODE");
    if (n.length > 64) throw new ConvexError("LONG_CODE");
    if (n === code.trim()) throw new ConvexError("SAME_CODE");
    await ctx.db.patch(s._id, { codeHash: await sha(n) });
    return null;
  },
});
