import net from "node:net";

// Pengecualian SEMPIT dari penjaga SSRF, khusus webhook keluar ke aplikasi di
// jaringan sendiri (mis. SIMRS). Hanya bisa diatur lewat environment server,
// tidak dari layar atau API. Format, dipisah koma:
//   WEBHOOK_INTERNAL_ALLOW=<id akun>|http://10.0.0.5/api/wabot/webhook
//
// Berlaku hanya bila SEMUANYA cocok: akun pemilik, protokol, IP, port, dan path.
// Host wajib IPv4 literal, sehingga tidak ada DNS yang bisa dialihkan.

const MAX_LENGTH = 300;

/** Hanya RFC 1918. Loopback, link-local (metadata cloud), dan CGNAT tetap ditolak. */
function isLanIPv4(ip: string): boolean {
  if (net.isIP(ip) !== 4) return false;
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Bentuk baku URL, atau null bila tidak memenuhi syarat. */
function canonical(raw: string): { href: string; ip: string } | null {
  if (!raw || raw.length > MAX_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname === "/") return null; // path wajib disebut, bukan seluruh server
  if (!isLanIPv4(url.hostname)) return null;
  return { href: url.href, ip: url.hostname };
}

/**
 * IP yang boleh dihubungi untuk webhook ini, atau null (perilaku biasa: alamat
 * internal ditolak). Dibaca ulang setiap pengiriman, jadi mencabut izin di
 * environment langsung menghentikan pengiriman walau URL-nya masih tersimpan.
 */
export function allowedInternalIp(ownerId: string, raw: string): string | null {
  const target = canonical(raw);
  if (!target || !ownerId) return null;
  for (const entry of (process.env.WEBHOOK_INTERNAL_ALLOW ?? "").split(",")) {
    const sep = entry.indexOf("|");
    if (sep < 1 || entry.slice(0, sep).trim() !== ownerId) continue;
    if (canonical(entry.slice(sep + 1).trim())?.href === target.href) return target.ip;
  }
  return null;
}
