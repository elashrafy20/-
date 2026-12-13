// يُصلح المفتاح لو نُسخ بترميز رابط (مثل %7C بدل |) دون طباعته
const v = process.env.CONVEX_DEPLOY_KEY2 || process.env.CONVEX_DEPLOY_KEY || "";
let k = v.trim();
try { if (/%[0-9A-Fa-f]{2}/.test(k)) k = decodeURIComponent(k); } catch {}
process.stdout.write(k);
