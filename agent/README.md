# طباعة الكاشير (KashierPrint.exe)
خدمة محلية صغيرة للويندوز تستقبل الفواتير وتذاكر المطبخ من النظام على `http://127.0.0.1:17777` وتطبعها مباشرة على الطابعة المختارة.
- `GET /status` قائمة الطابعات.
- `POST /print?printer=...&mm=80` جسم الطلب صورة PNG بترميز base64.
البناء: `zig cc -target x86_64-windows-gnu -O2 -municode -Wl,--subsystem,windows -o KashierPrint.exe agent.c app.rc -lws2_32 -lwinspool -lgdi32 -luser32 -lshell32 -ladvapi32` (يتطلب stb_image.h).
