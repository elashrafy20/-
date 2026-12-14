/*
 * طباعة الكاشير — خدمة طباعة محلية صغيرة لنظام الكاشير
 * تستقبل الفواتير وتذاكر المطبخ من المتصفح (على http://127.0.0.1:17777)
 * وتطبعها مباشرة على الطابعة المختارة بدون نافذة طباعة.
 */
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define FD_SETSIZE 512
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <winspool.h>
#include <shellapi.h>
typedef SOCKET sock_t;
#define strncasecmp _strnicmp
#define CLOSESOCK closesocket
#else
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#include <fcntl.h>
#include <netdb.h>
#include <sys/select.h>
#include <errno.h>
typedef int sock_t;
#define CLOSESOCK close
#define INVALID_SOCKET (-1)
#endif
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>

#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_NO_STDIO
#include "stb_image.h"

#define PORT 17777
#define VERSION "1.1"
#define MAX_BODY (24 * 1024 * 1024)

/* ---------------- أدوات نصية ---------------- */
typedef struct { char *p; size_t n, cap; } buf_t;
static void bput(buf_t *b, const char *s, size_t n) {
  if (b->n + n + 1 > b->cap) { b->cap = (b->n + n + 1) * 2; b->p = realloc(b->p, b->cap); }
  memcpy(b->p + b->n, s, n); b->n += n; b->p[b->n] = 0;
}
static void bstr(buf_t *b, const char *s) { bput(b, s, strlen(s)); }
static void bjson(buf_t *b, const char *s) { /* نص JSON مع الهروب */
  bstr(b, "\"");
  for (; *s; s++) {
    unsigned char c = (unsigned char)*s;
    if (c == '"' || c == '\\') { char t[2] = {'\\', (char)c}; bput(b, t, 2); }
    else if (c < 0x20) { char t[8]; snprintf(t, sizeof t, "\\u%04x", c); bstr(b, t); }
    else bput(b, (const char *)&c, 1);
  }
  bstr(b, "\"");
}
static int hexv(int c) { return isdigit(c) ? c - '0' : (tolower(c) - 'a' + 10); }
static void urldecode(char *s) {
  char *o = s;
  for (; *s; s++) {
    if (*s == '%' && isxdigit((unsigned char)s[1]) && isxdigit((unsigned char)s[2])) { *o++ = (char)(hexv(s[1]) * 16 + hexv(s[2])); s += 2; }
    else if (*s == '+') *o++ = ' ';
    else *o++ = *s;
  }
  *o = 0;
}
/* يستخرج قيمة معامل من نص الاستعلام */
static int qparam(const char *q, const char *key, char *out, size_t outn) {
  size_t kl = strlen(key);
  const char *p = q;
  while (p && *p) {
    if (!strncmp(p, key, kl) && p[kl] == '=') {
      p += kl + 1; size_t i = 0;
      while (*p && *p != '&' && i + 1 < outn) out[i++] = *p++;
      out[i] = 0; urldecode(out); return 1;
    }
    p = strchr(p, '&'); if (p) p++;
  }
  return 0;
}
static unsigned char *b64dec(const char *s, size_t n, size_t *outn) {
  static int T[256]; static int init = 0;
  if (!init) { for (int i = 0; i < 256; i++) T[i] = -1; const char *a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; for (int i = 0; i < 64; i++) T[(unsigned char)a[i]] = i; T['-'] = 62; T['_'] = 63; init = 1; }
  unsigned char *o = malloc(n * 3 / 4 + 4); size_t k = 0; int v = 0, bits = 0;
  for (size_t i = 0; i < n; i++) {
    int c = T[(unsigned char)s[i]]; if (c < 0) continue;
    v = (v << 6) | c; bits += 6;
    if (bits >= 8) { bits -= 8; o[k++] = (unsigned char)((v >> bits) & 0xFF); }
  }
  *outn = k; return o;
}

/* ---------------- الطباعة (ويندوز) ---------------- */
#ifdef _WIN32
static wchar_t *u8w(const char *s) {
  int n = MultiByteToWideChar(CP_UTF8, 0, s, -1, NULL, 0);
  wchar_t *w = malloc(n * sizeof(wchar_t)); MultiByteToWideChar(CP_UTF8, 0, s, -1, w, n); return w;
}
static char *w8u(const wchar_t *w) {
  int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, NULL, 0, NULL, NULL);
  char *s = malloc(n); WideCharToMultiByte(CP_UTF8, 0, w, -1, s, n, NULL, NULL); return s;
}
static void list_printers(buf_t *b) {
  DWORD need = 0, cnt = 0;
  EnumPrintersW(PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS, NULL, 4, NULL, 0, &need, &cnt);
  BYTE *mem = need ? malloc(need) : NULL;
  bstr(b, "[");
  if (mem && EnumPrintersW(PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS, NULL, 4, mem, need, &need, &cnt)) {
    PRINTER_INFO_4W *pi = (PRINTER_INFO_4W *)mem;
    for (DWORD i = 0; i < cnt; i++) { char *u = w8u(pi[i].pPrinterName); if (i) bstr(b, ","); bjson(b, u); free(u); }
  }
  bstr(b, "]"); free(mem);
  wchar_t def[512]; DWORD dl = 512;
  bstr(b, ",\"default\":");
  if (GetDefaultPrinterW(def, &dl)) { char *u = w8u(def); bjson(b, u); free(u); } else bstr(b, "\"\"");
}
/* يطبع صورة رمادية (صف بعد صف) على الطابعة، بعرض الورق كاملًا */
static int print_gray(const char *printer8, const unsigned char *px, int w, int h, int mm, const char *job8, char *err, size_t errn) {
  wchar_t *pn = u8w(printer8), *jn = u8w(job8 && *job8 ? job8 : "Kashier");
  HANDLE hp = NULL; int ok = 0; DEVMODEW *dm = NULL; HDC dc = NULL;
  if (!OpenPrinterW(pn, &hp, NULL)) { snprintf(err, errn, "printer not found"); goto done; }
  LONG sz = DocumentPropertiesW(NULL, hp, pn, NULL, NULL, 0);
  if (sz > 0) {
    dm = malloc(sz);
    if (DocumentPropertiesW(NULL, hp, pn, dm, NULL, DM_OUT_BUFFER) == IDOK) {
      if (mm > 0) {
        dm->dmPaperWidth = (short)(mm * 10);
        long len = (long)((double)h / w * mm * 10.0) + 60; if (len > 32000) len = 32000;
        dm->dmPaperLength = (short)len; dm->dmPaperSize = DMPAPER_USER;
        dm->dmFields |= DM_PAPERWIDTH | DM_PAPERLENGTH | DM_PAPERSIZE;
        DocumentPropertiesW(NULL, hp, pn, dm, dm, DM_IN_BUFFER | DM_OUT_BUFFER);
      }
    } else { free(dm); dm = NULL; }
  }
  dc = CreateDCW(L"WINSPOOL", pn, NULL, dm);
  if (!dc) { snprintf(err, errn, "cannot open printer"); goto done; }
  DOCINFOW di; memset(&di, 0, sizeof di); di.cbSize = sizeof di; di.lpszDocName = jn;
  if (StartDocW(dc, &di) <= 0) { snprintf(err, errn, "StartDoc failed"); goto done; }
  int pw = GetDeviceCaps(dc, HORZRES), ph = GetDeviceCaps(dc, VERTRES);
  if (pw <= 0) pw = w; if (ph <= 0) ph = h;
  int stride = (w + 3) & ~3;
  unsigned char *rows = malloc((size_t)stride * h);
  for (int y = 0; y < h; y++) memcpy(rows + (size_t)y * stride, px + (size_t)y * w, w);
  struct { BITMAPINFOHEADER h; RGBQUAD pal[256]; } bi; memset(&bi, 0, sizeof bi);
  for (int i = 0; i < 256; i++) { bi.pal[i].rgbRed = bi.pal[i].rgbGreen = bi.pal[i].rgbBlue = (BYTE)i; }
  bi.h.biSize = sizeof(BITMAPINFOHEADER); bi.h.biWidth = w; bi.h.biPlanes = 1; bi.h.biBitCount = 8; bi.h.biCompression = BI_RGB; bi.h.biClrUsed = 256;
  double scale = (double)pw / w;
  int rowsPerPage = (int)(ph / scale); if (rowsPerPage < 1) rowsPerPage = h;
  SetStretchBltMode(dc, COLORONCOLOR);
  for (int y0 = 0; y0 < h; y0 += rowsPerPage) {
    int n = h - y0 < rowsPerPage ? h - y0 : rowsPerPage;
    StartPage(dc);
    bi.h.biHeight = -n;
    StretchDIBits(dc, 0, 0, pw, (int)(n * scale + 0.5), 0, 0, w, n, rows + (size_t)y0 * stride, (BITMAPINFO *)&bi, DIB_RGB_COLORS, SRCCOPY);
    EndPage(dc);
  }
  EndDoc(dc); free(rows); ok = 1;
done:
  if (dc) DeleteDC(dc);
  if (hp) ClosePrinter(hp);
  free(dm); free(pn); free(jn);
  return ok;
}
#else
static void list_printers(buf_t *b) { bstr(b, "[\"Microsoft Print to PDF\",\"XP-80C\",\"Kitchen WiFi\"],\"default\":\"XP-80C\""); }
static int print_gray(const char *p, const unsigned char *px, int w, int h, int mm, const char *job, char *err, size_t errn) {
  (void)px; printf("PRINT printer=%s size=%dx%d mm=%d job=%s\n", p, w, h, mm, job); fflush(stdout); return 1;
}
#endif

/* ---------------- طابعات الشبكة (منفذ 9100) ---------------- */
static void set_nb(sock_t s, int on) {
#ifdef _WIN32
  u_long m = on ? 1 : 0; ioctlsocket(s, FIONBIO, &m);
#else
  int f = fcntl(s, F_GETFL, 0); fcntl(s, F_SETFL, on ? (f | O_NONBLOCK) : (f & ~O_NONBLOCK));
#endif
}
/* يحصل على بادئات الشبكات المحلية مثل 192.168.1 */
static int local_nets(char nets[][16], int max) {
  int n = 0; char host[256];
#ifndef _WIN32
  if (getenv("AGENT_NET")) { snprintf(nets[0], 16, "%s", getenv("AGENT_NET")); return 1; }
#endif
  if (gethostname(host, sizeof host) != 0) return 0;
  struct addrinfo hints, *res = NULL, *p; memset(&hints, 0, sizeof hints); hints.ai_family = AF_INET;
  if (getaddrinfo(host, NULL, &hints, &res) != 0) return 0;
  for (p = res; p && n < max; p = p->ai_next) {
    unsigned char *b = (unsigned char *)&((struct sockaddr_in *)p->ai_addr)->sin_addr;
    if (b[0] == 127 || (b[0] == 169 && b[1] == 254)) continue;
    char pre[16]; snprintf(pre, sizeof pre, "%d.%d.%d", b[0], b[1], b[2]);
    int dup = 0; for (int i = 0; i < n; i++) if (!strcmp(nets[i], pre)) dup = 1;
    if (!dup) strcpy(nets[n++], pre);
  }
  freeaddrinfo(res); return n;
}
/* يفحص شبكة /24 بحثًا عن أجهزة يفتح فيها منفذ الطباعة 9100 */
static int scan_net(const char *pre, char out[][16], int nout, int max) {
  for (int start = 1; start <= 254 && nout < max; start += 60) {
    sock_t ss[60]; int ids[60], cnt = 0; fd_set wf, ef; FD_ZERO(&wf); FD_ZERO(&ef); int mx = 0;
    for (int i = start; i < start + 60 && i <= 254; i++) {
      sock_t s = socket(AF_INET, SOCK_STREAM, 0); if (s == INVALID_SOCKET) continue;
      set_nb(s, 1);
      struct sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_port = htons(9100);
      char ip[24]; snprintf(ip, sizeof ip, "%s.%d", pre, i); a.sin_addr.s_addr = inet_addr(ip);
      connect(s, (struct sockaddr *)&a, sizeof a);
      FD_SET(s, &wf); FD_SET(s, &ef); if ((int)s > mx) mx = (int)s; ss[cnt] = s; ids[cnt] = i; cnt++;
    }
    struct timeval tv = {0, 450000};
    if (cnt && select(mx + 1, NULL, &wf, &ef, &tv) > 0) {
      for (int k = 0; k < cnt; k++) {
        if (FD_ISSET(ss[k], &wf) && !FD_ISSET(ss[k], &ef)) {
          int e = 0; socklen_t el = sizeof e; getsockopt(ss[k], SOL_SOCKET, SO_ERROR, (char *)&e, &el);
          if (!e && nout < max) snprintf(out[nout++], 16, "%s.%d", pre, ids[k]);
        }
      }
    }
    for (int k = 0; k < cnt; k++) CLOSESOCK(ss[k]);
  }
  return nout;
}
static int send_all(sock_t s, const unsigned char *d, size_t n) {
  while (n) { int k = send(s, (const char *)d, n > 65536 ? 65536 : (int)n, 0); if (k <= 0) return 0; d += k; n -= (size_t)k; }
  return 1;
}
/* يطبع الصورة مباشرة على طابعة شبكة بأوامر ESC/POS النقطية ثم يقص الورق */
static int print_raw_ip(const char *ip, int port, const unsigned char *px, int w, int h, char *err, size_t errn) {
  sock_t s = socket(AF_INET, SOCK_STREAM, 0); if (s == INVALID_SOCKET) { snprintf(err, errn, "socket failed"); return 0; }
  struct sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_port = htons((unsigned short)port); a.sin_addr.s_addr = inet_addr(ip);
  set_nb(s, 1); connect(s, (struct sockaddr *)&a, sizeof a);
  fd_set wf; FD_ZERO(&wf); FD_SET(s, &wf); struct timeval tv = {3, 0};
  int e = 1; socklen_t el = sizeof e;
  if (select((int)s + 1, NULL, &wf, NULL, &tv) <= 0 || (getsockopt(s, SOL_SOCKET, SO_ERROR, (char *)&e, &el), e)) { CLOSESOCK(s); snprintf(err, errn, "printer not reachable %s", ip); return 0; }
  set_nb(s, 0);
  int bw = (w + 7) / 8; buf_t b = {0};
  bput(&b, "\x1b\x40", 2);
  for (int y0 = 0; y0 < h; y0 += 240) {
    int n = h - y0 < 240 ? h - y0 : 240;
    unsigned char hd[8] = {0x1d, 0x76, 0x30, 0x00, (unsigned char)(bw & 255), (unsigned char)(bw >> 8), (unsigned char)(n & 255), (unsigned char)(n >> 8)};
    bput(&b, (const char *)hd, 8);
    unsigned char *row = calloc(bw, 1);
    for (int y = y0; y < y0 + n; y++) {
      memset(row, 0, bw);
      for (int x = 0; x < w; x++) if (px[(size_t)y * w + x] < 150) row[x >> 3] |= (unsigned char)(0x80 >> (x & 7));
      bput(&b, (const char *)row, bw);
    }
    free(row);
  }
  bput(&b, "\x1b\x64\x04\x1d\x56\x42\x00", 7);
  int ok = send_all(s, (const unsigned char *)b.p, b.n);
  CLOSESOCK(s); free(b.p);
  if (!ok) snprintf(err, errn, "send failed");
  return ok;
}

/* ---------------- خادم HTTP صغير ---------------- */
static void send_resp(sock_t c, int code, const char *origin, const char *ctype, const char *body) {
  char hdr[1024];
  const char *st = code == 200 ? "OK" : code == 204 ? "No Content" : code == 404 ? "Not Found" : code == 413 ? "Payload Too Large" : "Bad Request";
  size_t bl = body ? strlen(body) : 0;
  int n = snprintf(hdr, sizeof hdr,
    "HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %lu\r\n"
    "Access-Control-Allow-Origin: %s\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
    "Access-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\n"
    "Access-Control-Max-Age: 600\r\nVary: Origin\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
    code, st, ctype ? ctype : "application/json; charset=utf-8", (unsigned long)bl, origin && *origin ? origin : "*");
  send(c, hdr, n, 0);
  if (bl) send(c, body, (int)bl, 0);
}
static void handle(sock_t c) {
  buf_t r = {0};
  char tmp[65536]; size_t hend = 0; long clen = 0;
  for (;;) {
    int k = recv(c, tmp, sizeof tmp, 0); if (k <= 0) break;
    bput(&r, tmp, k);
    if (!hend) { char *e = strstr(r.p, "\r\n\r\n"); if (e) { hend = (size_t)(e - r.p) + 4;
        char *cl = NULL; for (char *q = r.p; q < r.p + hend; q++) if ((q == r.p || q[-1] == '\n') && !strncasecmp(q, "content-length:", 15)) { cl = q + 15; break; }
        if (cl) clen = strtol(cl, NULL, 10);
        if (clen > MAX_BODY) { send_resp(c, 413, "*", NULL, "{\"ok\":false,\"err\":\"too large\"}"); free(r.p); return; } } }
    if (hend && r.n >= hend + (size_t)clen) break;
    if (r.n > MAX_BODY + 65536) break;
  }
  if (!hend) { free(r.p); return; }
  char method[16] = {0}, path[4096] = {0};
  sscanf(r.p, "%15s %4095s", method, path);
  char origin[512] = "*";
  for (char *q = r.p; q < r.p + hend; q++) if ((q == r.p || q[-1] == '\n') && !strncasecmp(q, "origin:", 7)) {
    q += 7; while (*q == ' ') q++; size_t i = 0; while (*q && *q != '\r' && i + 1 < sizeof origin) origin[i++] = *q++; origin[i] = 0; break; }
  char *query = strchr(path, '?'); if (query) *query++ = 0; else query = "";
  if (!strcmp(method, "OPTIONS")) { send_resp(c, 204, origin, NULL, NULL); free(r.p); return; }
  if (!strcmp(method, "GET") && (!strcmp(path, "/") || !strcmp(path, "/status"))) {
    buf_t b = {0}; bstr(&b, "{\"ok\":true,\"app\":\"kashier-print\",\"v\":\"" VERSION "\",\"printers\":"); list_printers(&b); bstr(&b, "}");
    send_resp(c, 200, origin, NULL, b.p); free(b.p); free(r.p); return;
  }
  if (!strcmp(method, "GET") && !strcmp(path, "/scan")) {
    char nets[8][16]; int nn = 0; char netq[16] = "";
    if (qparam(query, "net", netq, sizeof netq) && *netq) { strcpy(nets[0], netq); nn = 1; } else nn = local_nets(nets, 8);
    char found[64][16]; int nf = 0;
    for (int i = 0; i < nn && nf < 64; i++) nf = scan_net(nets[i], found, nf, 64);
    buf_t b = {0}; bstr(&b, "{\"ok\":true,\"nets\":[");
    for (int i = 0; i < nn; i++) { if (i) bstr(&b, ","); bjson(&b, nets[i]); }
    bstr(&b, "],\"printers\":[");
    for (int i = 0; i < nf; i++) { if (i) bstr(&b, ","); bjson(&b, found[i]); }
    bstr(&b, "]}");
    send_resp(c, 200, origin, NULL, b.p); free(b.p); free(r.p); return;
  }
  if (!strcmp(method, "POST") && !strcmp(path, "/print")) {
    char printer[1024] = "", mmS[16] = "80", job[256] = "Kashier", err[256] = "";
    char ip[64] = "", portS[8] = "9100";
    qparam(query, "printer", printer, sizeof printer); qparam(query, "mm", mmS, sizeof mmS); qparam(query, "name", job, sizeof job);
    qparam(query, "ip", ip, sizeof ip); qparam(query, "port", portS, sizeof portS);
    if (!*printer && !*ip) { send_resp(c, 400, origin, NULL, "{\"ok\":false,\"err\":\"no printer\"}"); free(r.p); return; }
    size_t bn = 0; unsigned char *png = b64dec(r.p + hend, (size_t)clen, &bn);
    int w = 0, h = 0, ch = 0; unsigned char *px = stbi_load_from_memory(png, (int)bn, &w, &h, &ch, 1); free(png);
    if (!px) { send_resp(c, 400, origin, NULL, "{\"ok\":false,\"err\":\"bad image\"}"); free(r.p); return; }
    int ok = *ip ? print_raw_ip(ip, atoi(portS) > 0 ? atoi(portS) : 9100, px, w, h, err, sizeof err) : print_gray(printer, px, w, h, atoi(mmS), job, err, sizeof err);
    stbi_image_free(px);
    if (ok) send_resp(c, 200, origin, NULL, "{\"ok\":true}");
    else { buf_t b = {0}; bstr(&b, "{\"ok\":false,\"err\":"); bjson(&b, err); bstr(&b, "}"); send_resp(c, 200, origin, NULL, b.p); free(b.p); }
    free(r.p); return;
  }
  send_resp(c, 404, origin, NULL, "{\"ok\":false,\"err\":\"not found\"}"); free(r.p);
}
static int serve_loop(void) {
  sock_t s = socket(AF_INET, SOCK_STREAM, 0); if (s == INVALID_SOCKET) return 1;
  int one = 1; setsockopt(s, SOL_SOCKET, SO_REUSEADDR, (const char *)&one, sizeof one);
  struct sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_port = htons(PORT); a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (bind(s, (struct sockaddr *)&a, sizeof a) != 0) return 2;
  listen(s, 16);
  for (;;) { sock_t c = accept(s, NULL, NULL); if (c == INVALID_SOCKET) continue; handle(c); CLOSESOCK(c); }
}

#ifdef _WIN32
/* ---------------- أيقونة شريط المهام والتشغيل مع الويندوز ---------------- */
#define WM_TRAY (WM_APP + 1)
#define ID_AUTO 1001
#define ID_EXIT 1002
static NOTIFYICONDATAW nid;
static const wchar_t *RUNKEY = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
static int auto_on(void) { HKEY k; wchar_t v[1024]; DWORD n = sizeof v; int r = 0; if (RegOpenKeyExW(HKEY_CURRENT_USER, RUNKEY, 0, KEY_READ, &k) == ERROR_SUCCESS) { r = RegQueryValueExW(k, L"KashierPrint", NULL, NULL, (BYTE *)v, &n) == ERROR_SUCCESS; RegCloseKey(k); } return r; }
static void auto_set(int on) { HKEY k; if (RegOpenKeyExW(HKEY_CURRENT_USER, RUNKEY, 0, KEY_SET_VALUE, &k) != ERROR_SUCCESS) return;
  if (on) { wchar_t p[MAX_PATH], q[MAX_PATH + 4]; GetModuleFileNameW(NULL, p, MAX_PATH); swprintf(q, MAX_PATH + 4, L"\"%ls\"", p); RegSetValueExW(k, L"KashierPrint", 0, REG_SZ, (BYTE *)q, (DWORD)((wcslen(q) + 1) * sizeof(wchar_t))); }
  else RegDeleteValueW(k, L"KashierPrint");
  RegCloseKey(k); }
static LRESULT CALLBACK wndproc(HWND w, UINT m, WPARAM wp, LPARAM lp) {
  if (m == WM_TRAY && (LOWORD(lp) == WM_RBUTTONUP || LOWORD(lp) == WM_LBUTTONUP)) {
    POINT pt; GetCursorPos(&pt); HMENU mn = CreatePopupMenu();
    AppendMenuW(mn, MF_STRING | MF_GRAYED, 0, L"طباعة الكاشير تعمل ✓");
    AppendMenuW(mn, MF_SEPARATOR, 0, NULL);
    AppendMenuW(mn, MF_STRING | (auto_on() ? MF_CHECKED : 0), ID_AUTO, L"التشغيل مع بداية الويندوز");
    AppendMenuW(mn, MF_STRING, ID_EXIT, L"إيقاف خدمة الطباعة");
    SetForegroundWindow(w); TrackPopupMenu(mn, TPM_RIGHTBUTTON | TPM_LAYOUTRTL, pt.x, pt.y, 0, w, NULL); DestroyMenu(mn); return 0;
  }
  if (m == WM_COMMAND) {
    if (LOWORD(wp) == ID_AUTO) auto_set(!auto_on());
    if (LOWORD(wp) == ID_EXIT) { Shell_NotifyIconW(NIM_DELETE, &nid); PostQuitMessage(0); }
    return 0;
  }
  return DefWindowProcW(w, m, wp, lp);
}
static DWORD WINAPI server_thread(LPVOID p) { (void)p; int r = serve_loop(); if (r == 2) { MessageBoxW(NULL, L"المنفذ 17777 مستخدم. قد تكون خدمة الطباعة تعمل بالفعل.", L"طباعة الكاشير", MB_ICONWARNING | MB_RTLREADING | MB_RIGHT); ExitProcess(0); } return 0; }
int WINAPI wWinMain(HINSTANCE hi, HINSTANCE hp, PWSTR cmd, int show) {
  (void)hp; (void)cmd; (void)show;
  HANDLE mx = CreateMutexW(NULL, TRUE, L"KashierPrintAgentMutex");
  if (GetLastError() == ERROR_ALREADY_EXISTS) { MessageBoxW(NULL, L"خدمة طباعة الكاشير تعمل بالفعل (تجدها بجانب الساعة).", L"طباعة الكاشير", MB_ICONINFORMATION | MB_RTLREADING | MB_RIGHT); return 0; }
  /* تثبيت ذاتي: ينسخ نفسه إلى مجلد البرامج الخاص بالمستخدم ويعمل من هناك دائمًا */
  {
    wchar_t self[MAX_PATH], dir[MAX_PATH], dst[MAX_PATH];
    GetModuleFileNameW(NULL, self, MAX_PATH);
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", dir, MAX_PATH);
    if (n > 0 && n < MAX_PATH - 40) {
      wcscat(dir, L"\\KashierPrint"); CreateDirectoryW(dir, NULL);
      swprintf(dst, MAX_PATH, L"%ls\\KashierPrint.exe", dir);
      if (_wcsicmp(self, dst) != 0) {
        if (CopyFileW(self, dst, FALSE) || GetFileAttributesW(dst) != INVALID_FILE_ATTRIBUTES) {
          ReleaseMutex(mx); CloseHandle(mx);
          STARTUPINFOW si; PROCESS_INFORMATION pi; memset(&si, 0, sizeof si); si.cb = sizeof si;
          wchar_t cl[MAX_PATH + 4]; swprintf(cl, MAX_PATH + 4, L"\"%ls\"", dst);
          if (CreateProcessW(dst, cl, NULL, NULL, FALSE, 0, NULL, dir, &si, &pi)) { CloseHandle(pi.hProcess); CloseHandle(pi.hThread); return 0; }
          mx = CreateMutexW(NULL, TRUE, L"KashierPrintAgentMutex");
        }
      }
    }
  }
  WSADATA wd; WSAStartup(MAKEWORD(2, 2), &wd);
  auto_set(1);
  WNDCLASSW wc; memset(&wc, 0, sizeof wc); wc.lpfnWndProc = wndproc; wc.hInstance = hi; wc.lpszClassName = L"KashierPrintWnd"; RegisterClassW(&wc);
  HWND w = CreateWindowExW(0, L"KashierPrintWnd", L"", 0, 0, 0, 0, 0, HWND_MESSAGE, NULL, hi, NULL);
  memset(&nid, 0, sizeof nid); nid.cbSize = sizeof nid; nid.hWnd = w; nid.uID = 1; nid.uFlags = NIF_ICON | NIF_TIP | NIF_MESSAGE | NIF_INFO; nid.uCallbackMessage = WM_TRAY;
  nid.hIcon = LoadIconW(hi, MAKEINTRESOURCEW(1)); if (!nid.hIcon) nid.hIcon = LoadIconW(NULL, (LPCWSTR)IDI_APPLICATION);
  wcscpy(nid.szTip, L"طباعة الكاشير — تعمل");
  wcscpy(nid.szInfoTitle, L"طباعة الكاشير تعمل"); wcscpy(nid.szInfo, L"الفواتير وتذاكر المطبخ ستُطبع مباشرة. تعمل تلقائيًا مع بداية الويندوز."); nid.dwInfoFlags = NIIF_INFO;
  Shell_NotifyIconW(NIM_ADD, &nid);
  CreateThread(NULL, 0, server_thread, NULL, 0, NULL);
  MSG msg; while (GetMessageW(&msg, NULL, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  ReleaseMutex(mx); return 0;
}
#else
int main(void) { printf("listening on %d\n", PORT); fflush(stdout); return serve_loop(); }
#endif
