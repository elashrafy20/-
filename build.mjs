// يبني النسخة المنشورة: يجلب ملف النظام ويحقن رابط Convex ومكتبة الاتصال
import fs from "node:fs";
const url = process.env.CONVEX_URL;
if (!url) { console.error("CONVEX_URL غير موجود — تأكد من إضافة CONVEX_DEPLOY_KEY في إعدادات Vercel"); process.exit(1); }
const SRC = process.env.APP_SRC || "https://raw.githubusercontent.com/elashrafy20/-/kashier/app/index.html";
let html = fs.existsSync("app/index.html") ? fs.readFileSync("app/index.html", "utf8") : await (await fetch(SRC)).text();
if (!html.includes("نظام الكاشير")) { console.error("تعذّر جلب ملف النظام"); process.exit(1); }
fs.mkdirSync("dist", { recursive: true });
fs.copyFileSync("node_modules/convex/dist/browser.bundle.js", "dist/convex.js");
const inject = `<script>window.__CVX__=${JSON.stringify(url)}</script><script src="/convex.js"></script>`;
html = html.replace("</head>", inject + "</head>");
fs.writeFileSync("dist/index.html", html);
console.log("✓ تم البناء:", url);
