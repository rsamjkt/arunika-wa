// Flag `secure` cookie sesi ditentukan dari protokol yang benar-benar dipakai
// browser, bukan NODE_ENV. Akses resmi lewat Caddy (https) → Caddy mengirim
// X-Forwarded-Proto: https → cookie Secure. Akses langsung http://<ip>:4000 di
// LAN → cookie non-Secure; kalau tetap Secure, browser menolak cookie di http
// dan user terpental balik ke /login padahal sandi benar.
//
// Memalsukan X-Forwarded-Proto tidak berbahaya: penyerang hanya bisa membuat
// cookie MILIKNYA SENDIRI jadi Secure (lebih ketat), tak pernah melonggarkan
// cookie user lain.
export function isHttpsRequest(headers: Headers, url: URL): boolean {
  const xfp = headers.get("x-forwarded-proto");
  if (xfp) return xfp.split(",")[0].trim().toLowerCase() === "https";
  return url.protocol === "https:";
}
