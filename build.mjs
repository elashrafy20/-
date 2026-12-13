// يبني النسخة المنشورة: يجلب ملفات النظام ويحقن رابط Convex وإعدادات التطبيق (أيقونة، شاشة بداية)
import fs from "node:fs";
const url = process.env.CONVEX_URL;
if (!url) { console.error("CONVEX_URL missing"); process.exit(1); }
const RAW = process.env.APP_RAW || "https://raw.githubusercontent.com/elashrafy20/-/kashier/app/";
const BUST = "?t=" + Date.now();
const get = async (p, bin) => {
  if (fs.existsSync("app/" + p)) return bin ? fs.readFileSync("app/" + p) : fs.readFileSync("app/" + p, "utf8");
  const r = await fetch(RAW + p + BUST, { cache: "no-store" }); if (!r.ok) throw new Error("fetch " + p + " " + r.status);
  return bin ? Buffer.from(await r.arrayBuffer()) : await r.text();
};
let html = await get("index.html");
if (!html.includes("نظام الكاشير")) { console.error("app fetch failed"); process.exit(1); }
fs.mkdirSync("dist/pwa", { recursive: true });
fs.copyFileSync("node_modules/convex/dist/browser.bundle.js", "dist/convex.js");
const SPL = [[1320,2868,440,956,3],[1206,2622,402,874,3],[1290,2796,430,932,3],[1179,2556,393,852,3],[1284,2778,428,926,3],[1170,2532,390,844,3],[1125,2436,375,812,3],[1242,2688,414,896,3],[828,1792,414,896,2],[750,1334,375,667,2],[1640,2360,820,1180,2],[2048,2732,1024,1366,2]];
const files = ["icon-180.png","icon-192.png","icon-512.png","icon-maskable-512.png","favicon-32.png","icon.svg","manifest.webmanifest",...SPL.map(s=>`splash-${s[0]}x${s[1]}.jpg`)];
for (const f of files) fs.writeFileSync("dist/pwa/" + f, await get("pwa/" + f, true));
fs.copyFileSync("dist/pwa/manifest.webmanifest", "dist/manifest.webmanifest");
try { const extra = JSON.parse(await get("extra.json")); for (const f of extra) fs.writeFileSync("dist/" + f, await get(f, true)); } catch (e) { console.warn("extra files:", e.message); }
fs.copyFileSync("dist/pwa/icon-180.png", "dist/apple-touch-icon.png");
const head = [
  `<meta name="application-name" content="الكاشير">`,
  `<meta name="apple-mobile-web-app-capable" content="yes">`,
  `<meta name="mobile-web-app-capable" content="yes">`,
  `<meta name="apple-mobile-web-app-title" content="الكاشير">`,
  `<meta name="apple-mobile-web-app-status-bar-style" content="default">`,
  `<meta name="theme-color" content="#F5F7FA">`,
  `<meta name="format-detection" content="telephone=no">`,
  `<link rel="manifest" href="/manifest.webmanifest">`,
  `<link rel="icon" type="image/png" sizes="32x32" href="/pwa/favicon-32.png">`,
  `<link rel="icon" type="image/svg+xml" href="/pwa/icon.svg">`,
  `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`,
  ...SPL.map(([w,h,cw,ch,d]) => `<link rel="apple-touch-startup-image" media="(device-width: ${cw}px) and (device-height: ${ch}px) and (-webkit-device-pixel-ratio: ${d}) and (orientation: portrait)" href="/pwa/splash-${w}x${h}.jpg?v=2">`),
  `<style>html{-webkit-text-size-adjust:100%;text-size-adjust:100%;touch-action:manipulation}body,button,a,input,select,textarea,label{touch-action:manipulation}</style>`,
  `<script>(function(){var p=function(e){e.preventDefault()};document.addEventListener('gesturestart',p,{passive:false});document.addEventListener('gesturechange',p,{passive:false});document.addEventListener('gestureend',p,{passive:false});document.addEventListener('touchmove',function(e){if(e.touches&&e.touches.length>1)e.preventDefault()},{passive:false})})()</script>`,
  `<style>@media (display-mode: standalone){html,body{overscroll-behavior:none}body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}input,textarea,select,[contenteditable]{-webkit-user-select:text;user-select:text}}</style>`,
  `<script>window.__CVX__=${JSON.stringify(url)}</script><script src="/convex.js"></script>`,
].join("");
html = html.replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">');
html = html.replace("</head>", head + "</head>");
fs.writeFileSync("dist/index.html", html);
console.log("build ok:", url, files.length, "assets");
